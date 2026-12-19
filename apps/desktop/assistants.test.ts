import http from "node:http";
import net from "node:net";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const { createAssistants, TOOLS, MODERN } = require("./assistants.js");
const { createPhoneInbox, PHONE_INBOX_TTL_MS } = require("./okfilow-phone.js");

type Reply = { status: number; headers: http.IncomingHttpHeaders; json: any };
const ID = "assistant-on-this-pc";
const stops: (() => Promise<unknown>)[] = [];
afterEach(async () => { for (const s of stops.splice(0)) await s(); });

const freePort = () => new Promise<number>((resolve) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address() as net.AddressInfo; s.close(() => resolve(port)); });
});

async function setup(patch: Record<string, unknown> | null = { on: true, points: true, ask: true }) {
  const port = await freePort();
  const world: any = { settings: {} as any, offline: false, time: 1_000_000, points: "# Intro\n- hello", logs: [] as string[], signals: [] as string[], withdrawn: [] as string[], mayAsk: [] as boolean[] };
  Object.assign(world, { during: async () => {}, saveFails: false });
  const inbox = createPhoneInbox({ now: () => world.time });
  const a = createAssistants({
    getSettings: () => world.settings, saveSettings: (s: unknown) => { if (world.saveFails) throw new Error("disk full"); world.settings = s; }, port, version: "1.2.3",
    logLine: (l: string) => world.logs.push(l), facts: () => ({ offline: world.offline, presenting: false, okFilow: true }),
    readPoints: async () => { await world.during(); return world.points; }, ask: (p: any) => inbox.add({ enabled: true }, { ...p, id: ID }),
    withdraw: (k: string) => world.withdrawn.push(k), mayAsk: (on: boolean) => world.mayAsk.push(on),
    signal: (kind: string, name: string) => world.signals.push(`${kind}:${name}`), now: () => world.time,
  });
  stops.push(() => a.stop());
  const made = patch ? await a.configure(patch) : null;
  const key: string = made?.key ?? "";
  const raw = (body: unknown, headers: Record<string, string | undefined> = {}, opts: { method?: string; path?: string } = {}) => new Promise<Reply>((resolve, reject) => {
    const all = { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...headers };
    const req = http.request({ host: "127.0.0.1", port, method: opts.method ?? "POST", path: opts.path ?? "/mcp", headers: Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) as Record<string, string> }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c)).on("end", () => resolve({ status: res.statusCode!, headers: res.headers, json: text ? JSON.parse(text) : null }));
    });
    req.on("error", reject);
    req.end(typeof body === "string" ? body : JSON.stringify(body));
  });
  /** A request in the new revision, as a client sends it. */
  const rpc = (method: string, params: Record<string, unknown> = {}, headers: Record<string, string | undefined> = {}) => raw(
    { jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": MODERN, "io.modelcontextprotocol/clientInfo": { name: "claude-code", title: "Claude Code", version: "2" }, "io.modelcontextprotocol/clientCapabilities": {} } } },
    { "MCP-Protocol-Version": MODERN, "Mcp-Method": method, ...(typeof params.name === "string" ? { "Mcp-Name": params.name } : {}), ...headers });
  const call = async (name: string, args: Record<string, unknown> = {}) => (await rpc("tools/call", { name, arguments: args })).json.result;
  return { port, world, inbox, a, key, raw, rpc, call };
}

describe("who gets in", () => {
  it("does not listen until it is switched on, and stops at once when switched off", async () => {
    const s = await setup(null);
    await s.a.apply();
    await expect(s.rpc("tools/list")).rejects.toThrow(/ECONNREFUSED|ECONNRESET/);
    expect(s.a.status()).toMatchObject({ on: false, hasKey: false, state: "off" });
    await s.a.configure({ on: true });
    expect(s.a.status()).toMatchObject({ on: true, points: false, ask: false, hasKey: true, state: "on" });
    await s.a.configure({ on: false });
    await expect(s.rpc("tools/list")).rejects.toThrow(/ECONNREFUSED|ECONNRESET/);
  });

  it("refuses every request without the right key, before it looks at anything else", async () => {
    const s = await setup();
    for (const Authorization of [undefined, "", "Bearer", `Bearer ${"a".repeat(43)}`, s.key, `Basic ${s.key}`, `Bearer ${s.key}x`]) {
      for (const path of ["/mcp", "/"]) {
        const r = await s.raw("{", { Authorization }, { path });
        expect([r.status, r.json], String(Authorization)).toEqual([401, null]);
      }
    }
    expect(s.a.status().last).toBeNull();
  });

  it("keeps only a hash of the key, gives the key once, and ends the old one when there is a new one", async () => {
    const s = await setup();
    expect(s.key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify([s.world.settings, s.world.logs, s.a.status()])).not.toContain(s.key);
    expect((await s.a.configure({ points: false })).key).toBeUndefined();
    const again = await s.a.configure({ newKey: true });
    expect(again.key).not.toBe(s.key);
    expect((await s.rpc("tools/list")).status).toBe(401);
    expect((await s.rpc("tools/list", {}, { Authorization: `Bearer ${again.key}` })).status).toBe(200);
  });

  it("lets no web page in, even with the key: any Origin, or another Host, is refused", async () => {
    const s = await setup();
    for (const Origin of ["https://evil.example", "null", `http://127.0.0.1:${s.port}`]) expect((await s.rpc("tools/list", {}, { Origin })).status).toBe(403);
    for (const Host of ["evil.example", `evil.example:${s.port}`, "127.0.0.1", `127.0.0.1.evil.example:${s.port}`]) expect((await s.rpc("tools/list", {}, { Host })).status).toBe(403);
    expect((await s.rpc("tools/list", {}, { Host: `localhost:${s.port}` })).status).toBe(200);
  });

  it("listens on this PC only, says when the port is taken, and limits size and pace", async () => {
    const s = await setup();
    expect((await s.raw("x".repeat(70_000))).status).toBe(413);
    let limited = 0;
    for (let i = 0; i < 125; i++) if ((await s.rpc("ping")).status === 429) limited++;
    expect(limited).toBeGreaterThan(0);
    s.world.time += 61_000;
    expect((await s.rpc("ping")).status).toBe(200);
    const other = createAssistants({ getSettings: () => s.world.settings, saveSettings: () => {}, port: s.port, version: "1", facts: () => ({ offline: false }), readPoints: () => "", ask: () => ({}) });
    await other.apply();
    expect(other.status().state).toBe("busy");
    expect(require("node:fs").readFileSync(require.resolve("./assistants.js"), "utf8")).toMatch(/s\.listen\(port, "127\.0\.0\.1",/);
  });
});

describe("the protocol", () => {
  it("speaks the new revision: discover, list, call, and the errors a client acts on", async () => {
    const s = await setup();
    const d = (await s.rpc("server/discover")).json.result;
    expect(d).toMatchObject({ resultType: "complete", supportedVersions: [MODERN], capabilities: { tools: {} }, ttlMs: 0, cacheScope: "private" });
    expect(d._meta["io.modelcontextprotocol/serverInfo"]).toMatchObject({ name: "filow", version: "1.2.3" });
    expect((await s.rpc("tools/list")).json.result.tools.map((t: any) => t.name)).toEqual(TOOLS.map((t: any) => t.name));
    const err = async (r: Promise<Reply>) => { const x = await r; return [x.status, x.json.error.code]; };
    expect(await err(s.rpc("resources/list"))).toEqual([404, -32601]);
    expect(await err(s.rpc("initialize"))).toEqual([404, -32601]);
    expect(await err(s.rpc("tools/list", {}, { "Mcp-Method": "tools/call" }))).toEqual([400, -32020]);
    expect(await err(s.rpc("tools/call", { name: "filow_status" }, { "Mcp-Name": "filow_ask" }))).toEqual([400, -32020]);
    expect(await err(s.rpc("tools/list", {}, { "MCP-Protocol-Version": undefined }))).toEqual([400, -32020]);
    expect(await err(s.rpc("tools/call", { name: "constructor" }))).toEqual([400, -32602]);
    const late = await s.raw({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { "MCP-Protocol-Version": "2030-01-01" });
    expect([late.status, late.json.error.code, late.json.error.data]).toEqual([400, -32022, { supported: [MODERN], requested: "2030-01-01" }]);
    expect((await s.rpc("tools/call", { name: "filow_status" }, { "Mcp-Name": `=?base64?${Buffer.from("filow_status").toString("base64")}?=` })).status).toBe(200);
  });

  it("speaks the older revisions: initialize, a notification, then calls under the name given first", async () => {
    const s = await setup();
    const init = await s.raw({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "codex", version: "1" } } });
    expect(init.json.result).toMatchObject({ protocolVersion: "2025-06-18", serverInfo: { name: "filow" }, capabilities: { tools: {} } });
    const session = { "Mcp-Session-Id": String(init.headers["mcp-session-id"]), "MCP-Protocol-Version": "2025-06-18" };
    const note = await s.raw({ jsonrpc: "2.0", method: "notifications/initialized" }, session);
    expect([note.status, note.json]).toEqual([202, null]);
    const r = await s.raw({ jsonrpc: "2.0", id: "a", method: "tools/call", params: { name: "filow_status" } }, session);
    expect(r.json).toMatchObject({ id: "a", result: { structuredContent: { offline: false, presenting: false } } });
    expect(s.a.status().last).toMatchObject({ name: "codex", tool: "filow_status" });
    expect((await s.raw({ jsonrpc: "2.0", id: 2, method: "nope" })).json.error.code).toBe(-32601);
    const unknown = await s.raw({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "1999-01-01" } });
    expect(unknown.json.result.protocolVersion).toBe("2025-11-25");
  });

  it("answers what is not a request with an error, and has no GET or DELETE", async () => {
    const s = await setup();
    expect((await s.raw("{")).json.error.code).toBe(-32700);
    for (const bad of [[], [{ jsonrpc: "2.0", id: 1, method: "ping" }], null, 5, { id: 1, method: "ping" }, { jsonrpc: "2.0", id: {}, method: "ping" }]) expect((await s.raw(JSON.stringify(bad))).json.error.code).toBe(-32600);
    for (const method of ["GET", "DELETE"]) expect((await s.raw("", {}, { method })).status).toBe(405);
    expect((await s.raw("{}", {}, { path: "/other" })).status).toBe(404);
  });
});

describe("what an assistant may do", () => {
  it("reads the talking points only with that switch on, and the signal names it", async () => {
    const s = await setup({ on: true });
    expect((await s.call("filow_talking_points")).isError).toBe(true);
    expect((await s.call("filow_ask", { question: "hi" })).isError).toBe(true);
    expect(s.world.signals).toEqual([]);
    await s.a.configure({ points: true });
    expect((await s.call("filow_talking_points")).content[0].text).toBe("# Intro\n- hello");
    expect(s.world.signals).toEqual(["script:Claude Code"]);
    expect(s.world.mayAsk.at(-1)).toBe(false);
  });

  it("gives nothing but the status while Filow is Offline, and takes back what waits", async () => {
    const s = await setup();
    const { id } = (await s.call("filow_ask", { question: "What is next?" })).structuredContent;
    s.world.offline = true;
    s.a.offlineChanged();
    expect(s.world.withdrawn).toEqual(["q1"]);
    for (const [name, args] of [["filow_talking_points", {}], ["filow_ask", { question: "hi" }], ["filow_answer", { id }]] as const) expect((await s.call(name, args)).content[0].text).toMatch(/Offline/);
    expect((await s.call("filow_status")).structuredContent).toEqual({ offline: true, presenting: null, may_read_talking_points: false, may_ask: false });
    expect(s.world.signals).toEqual([]);
  });

  it("gets an answer only after the user's yes", async () => {
    const s = await setup();
    const asked = (await s.call("filow_ask", { question: "What is next?" })).structuredContent;
    expect(asked.state).toBe("waiting");
    expect((await s.call("filow_answer", { id: asked.id })).structuredContent).toEqual({ state: "waiting" });
    expect((await s.call("filow_ask", { question: "Another" })).isError).toBe(true);
    const opened = s.inbox.open();
    expect(opened).toMatchObject({ key: "q1", text: "What is next?", device: "Claude Code" });
    s.a.update("q1", "answering");
    const wait = s.call("filow_answer", { id: asked.id, wait_seconds: 20 });
    setTimeout(() => s.a.update("q1", "answered", "The demo."), 50);
    expect((await wait).structuredContent).toEqual({ state: "answered", answer: "The demo." });
    expect(s.world.signals).toEqual(["ask:Claude Code"]);
    s.a.update("q1", "failed");
    expect((await s.call("filow_answer", { id: asked.id })).structuredContent.state).toBe("answered");
  });

  it("learns of a no, of nobody looking, and of nothing about a question that is not its own", async () => {
    const s = await setup();
    const { id } = (await s.call("filow_ask", { question: "One" })).structuredContent;
    s.a.update("q9", "answered", "someone else's");
    expect((await s.call("filow_answer", { id })).structuredContent).toEqual({ state: "waiting" });
    s.world.time += PHONE_INBOX_TTL_MS;
    expect((await s.call("filow_answer", { id })).structuredContent).toEqual({ state: "expired" });
    s.a.update("q1", "declined");
    expect((await s.call("filow_answer", { id })).structuredContent).toEqual({ state: "declined" });
    for (const other of ["q1", "", undefined, "__proto__"]) expect((await s.call("filow_answer", { id: other })).isError).toBe(true);
  });

  it("takes a question back, and so do a new key, the switch and Off", async () => {
    const s = await setup();
    const { id } = (await s.call("filow_ask", { question: "One" })).structuredContent;
    expect((await s.call("filow_cancel", { id })).structuredContent).toEqual({ state: "cancelled" });
    s.a.update("q1", "answered", "too late");
    expect((await s.call("filow_answer", { id })).structuredContent).toEqual({ state: "cancelled" });
    expect(s.world.withdrawn).toEqual(["q1"]);
    for (const patch of [{ newKey: true }, { ask: false }, { on: false }]) {
      const t = await setup();
      await t.call("filow_ask", { question: "One" });
      await t.a.configure(patch);
      expect(t.world.withdrawn, JSON.stringify(patch)).toEqual(["q1"]);
    }
  });

  it("ends a wait when the client goes away or the server stops", async () => {
    const s = await setup();
    const { id } = (await s.call("filow_ask", { question: "One" })).structuredContent;
    const wait = s.call("filow_answer", { id, wait_seconds: 25 }).catch((e: Error) => e.message);
    await new Promise((r) => setTimeout(r, 100));
    await s.a.configure({ on: false });
    expect(await wait).toMatch(/hang up|ECONNRESET/);
  });

  it("never writes a question, an answer or a name into the log", async () => {
    const s = await setup();
    await s.call("filow_ask", { question: "Secret merger?" });
    await s.call("filow_talking_points");
    expect(s.world.logs.join("\n")).not.toMatch(/Secret|Claude|hello/);
  });
});

describe("a change in the middle", () => {
  it("gives nothing when the switch, Offline or the key changed while the points were read", async () => {
    const s = await setup();
    s.world.during = async () => { await s.a.configure({ points: false }); };
    expect((await s.call("filow_talking_points")).content[0].text).toMatch(/switched this off/);
    await s.a.configure({ points: true });
    s.world.during = async () => { s.world.offline = true; };
    expect((await s.call("filow_talking_points")).isError).toBe(true);
    s.world.offline = false;
    expect(s.world.signals).toEqual([]);
    // the saved key changes without the server closing: the old key's answer is held back
    s.world.during = async () => { s.world.settings = { assistants: { ...s.world.settings.assistants, keyHash: "0".repeat(64) } }; };
    expect(await s.rpc("tools/call", { name: "filow_talking_points" })).toMatchObject({ status: 401, json: null });
  });

  it("gives no answer once questions are switched off", async () => {
    const s = await setup();
    const { id } = (await s.call("filow_ask", { question: "One" })).structuredContent;
    s.a.update("q1", "answering");
    s.a.update("q1", "answered", "The demo.");
    await s.a.configure({ ask: false });
    const r = await s.call("filow_answer", { id });
    expect([r.isError, JSON.stringify(r).includes("The demo.")]).toEqual([true, false]);
  });

  it("closes when a right cannot be taken away on the disk, and stays open when one cannot be given", async () => {
    for (const patch of [{ on: false }, { points: false }, { ask: false }, { newKey: true }]) {
      const s = await setup();
      s.world.saveFails = true;
      await expect(s.a.configure(patch)).rejects.toThrow("disk full");
      await expect(s.rpc("ping")).rejects.toThrow(/ECONNREFUSED|ECONNRESET/);
      expect(s.a.status().state).toBe("off");
    }
    const s = await setup({ on: true });
    s.world.saveFails = true;
    await expect(s.a.configure({ points: true })).rejects.toThrow("disk full");
    expect((await s.rpc("ping")).status).toBe(200);
    await s.a.askOff(); // the panel calls this: it must not throw
    await expect(s.rpc("ping")).rejects.toThrow(/ECONNREFUSED|ECONNRESET/);
  });
});

describe("a question's life", () => {
  it("does not expire while it is on screen, and a finished answer cannot be cancelled away", async () => {
    const s = await setup();
    const { id } = (await s.call("filow_ask", { question: "One" })).structuredContent;
    s.world.time += PHONE_INBOX_TTL_MS - 1000;
    s.a.update("q1", "opened");
    s.world.time += 30_000;
    expect((await s.call("filow_answer", { id })).structuredContent).toEqual({ state: "waiting" });
    s.a.update("q1", "answering");
    s.a.update("q1", "answered", "Yes.");
    expect((await s.call("filow_cancel", { id })).structuredContent).toEqual({ state: "answered" });
    expect((await s.call("filow_answer", { id })).structuredContent).toEqual({ state: "answered", answer: "Yes." });
  });

  it("keeps one that is being answered through many others, and forgets old finished ones", async () => {
    const s = await setup();
    const first = (await s.call("filow_ask", { question: "First" })).structuredContent.id;
    s.inbox.open(); s.inbox.done("q1", "yes"); s.a.update("q1", "answering");
    const ids: string[] = [];
    for (let i = 0; i < 25; i++) {
      const { id } = (await s.call("filow_ask", { question: "More" })).structuredContent;
      ids.push(id);
      s.inbox.drop(s.world.withdrawn.length ? `q${i + 2}` : "q2");
      await s.call("filow_cancel", { id });
    }
    expect((await s.call("filow_answer", { id: first })).structuredContent).toEqual({ state: "answering" });
    expect((await s.call("filow_answer", { id: ids[0] })).isError).toBe(true);
    expect((await s.call("filow_answer", { id: ids[24] })).structuredContent).toEqual({ state: "cancelled" });
  });

  it("stops waiting when only the client leaves", async () => {
    const s = await setup();
    const { id } = (await s.call("filow_ask", { question: "One" })).structuredContent;
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "filow_answer", arguments: { id, wait_seconds: 25 } } });
    const req = http.request({ host: "127.0.0.1", port: s.port, method: "POST", path: "/mcp", headers: { Authorization: `Bearer ${s.key}` } });
    req.on("error", () => {});
    req.end(body);
    await vi.waitFor(() => expect(s.a.waiting()).toBe(1));
    req.destroy();
    await vi.waitFor(() => expect(s.a.waiting()).toBe(0));
  });
});
