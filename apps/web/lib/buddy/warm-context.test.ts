import * as roleStore from "@/lib/modelRoles/store";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as learn } from "@/app/api/buddy/memory/route";
import { localRunnerOptions, prepareLocalChat, type LocalChatTurn } from "./local-runner";
import { localJson } from "@/lib/whiteboard/local";
import { askOllama, warmLocalModel, type LocalHelper } from "./providers";
vi.mock("@/lib/sysinfo", () => ({
  detectedGpu: async () => ({ ollama: false }),
  powerSaverActive: async () => false,
  gpuInfo: async () => ({ kind: "none", vramTotalGb: null }),
  machineInfo: () => ({ ramGb: 16, cores: 8, freeDiskGb: 500, gpu: { kind: "none", vramGb: null } }),
}));
vi.mock("@/lib/decide/clef", () => ({ OLLAMA_URL: () => "http://127.0.0.1:11435", clefTarget: async () => ({ model: null, server: null }) }));
const helper = vi.hoisted(() => ({ model: "answer", pointer: "pointer" } as LocalHelper));
vi.mock("@/lib/modelRoles/helper", () => ({ pinHelper: () => ({ ...helper, pictures: true }) }));
beforeEach(() => {
  (globalThis as typeof globalThis & { filowScreenBatches?: Map<string, unknown> }).filowScreenBatches?.clear();
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
it("warms both runners with the answer context, without pre-filling a different dated prefix", async () => {
  vi.stubEnv("BUDDY_LOCAL_MODEL", "");
  const calls: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (String(url).endsWith("/api/version")) return Response.json({ version: "0.40.0" });
    if (String(url).endsWith("/api/tags")) return Response.json({ models: [{ name: "lfm3-vl" }] });
    calls.push(JSON.parse(init.body));
    return String(url).endsWith("/api/chat") ? new Response('{"message":{"content":"ok"},"done":true}\n') : Response.json({ done: true });
  }));
  expect(await warmLocalModel("standard")).toEqual({ model: "answer", ok: true });
  for await (const part of askOllama({ question: "q", images: [], screens: [] }, undefined, { model: "answer", pictures: false })) expect(part).toBe("ok");
  expect(calls).toHaveLength(3);
  for (const model of ["answer", "pointer"]) {
    const warm = calls.find(c => c.model === model && !c.messages)!;
    expect(warm).toEqual({ model, keep_alive: "30m", options: { num_ctx: 8192 } });
  }
  expect(calls[2].options).toMatchObject({ num_ctx: 8192 });
  expect(calls[2].options).not.toHaveProperty("num_batch");
  expect(calls[2].keep_alive).toBe("30m");
});
it.each([
  ["lfm3-vl", "pointer"],
  ["answer", "lfm3-vl:latest"],
])("keeps the sizing of answer %s and pointer %s through warm-up and turns", async (answer, pointer) => {
  vi.stubEnv("BUDDY_LOCAL_MODEL", "");
  vi.stubEnv("ACCESS_PASSWORD", "");
  Object.assign(helper, { model: answer, pointer });
  const calls: Array<{ model: string; options: { num_ctx: number; num_batch?: number; num_predict?: number }; messages?: { role: string; content: string }[] }> = [];
  let empty = true;
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (String(url).endsWith("/api/version")) return Response.json({ version: "0.40.19" });
    if (String(url).endsWith("/api/tags")) return Response.json({ models: [{ name: "lfm3-vl" }] });
    const body = JSON.parse(init.body);
    calls.push(body);
    if (!body.messages) return Response.json({ done: true });
    if (!body.stream) return Response.json({ message: { content: "{}" } });
    const content = empty ? "" : "ME: teaches";
    empty = false;
    return new Response(JSON.stringify({ message: { content }, done: true }));
  }));
  const small = answer === "answer" ? pointer : answer;
  const other = small === answer ? pointer : answer;
  const ask = async (question: string, images: string[] = []) => {
    const screens = images.map((_, i) => ({ index: i + 1, width: 512, height: 288 }));
    for await (const _ of askOllama({ question, screens, images }, undefined, { model: small, pictures: true })) { /* drain retry too */ }
  };
  const sizes = () => calls.splice(0).map(c => [c.model, c.options.num_ctx, c.options.num_batch]);
  const expectedWarm = (batch: number, read: boolean) => [pointer, answer, ...(read ? [answer] : [])].map(model => [model, 8192, model === small ? batch : undefined]);
  const log = vi.fn();
  vi.stubGlobal("__filowPerfLog", log);
  const loads = () => log.mock.calls.filter(([line]) => String(line).startsWith("okfilow: local dispatch run=- kind=load"));
  try {
    await warmLocalModel("standard", { readAhead: true });
    expect(loads()).toHaveLength(1);
    expect(sizes()).toEqual(expectedWarm(512, answer === small));
    await ask("Where is Save?", ["image"]);
    expect(sizes()).toEqual(Array(3).fill([small, 8192, 512]));
    for (const [question, images] of [
      ["Where is Save?" + " red".repeat(600), ["image"]],
      ["where " + "表".repeat(180), []],
      ["which cell? " + "column ".repeat(30), ["one", "two"]],
    ] as const) {
      await ask(question, [...images]);
      expect(calls[0].messages).toEqual([calls[1].messages![0]]);
      expect(calls[0].options.num_predict).toBe(1);
      expect(sizes()).toEqual([[small, 8192, 512], [small, 8192, 512]]);
    }
    const response = await learn(new Request("http://unit.invalid/api/buddy/memory", {
      method: "POST", body: JSON.stringify({ question: "I teach", provider: "local" }),
    }));
    expect(await response.json()).toEqual({ facts: [{ kind: "me", text: "teaches" }] });
    expect(sizes()).toEqual([[answer, 8192, answer === small ? 512 : undefined]]);
    await localJson(small, "Return JSON", "edit this", {}, { timeoutMs: 1000 });
    expect(sizes()).toEqual([[small, 8192, 512]]);
    await localJson(other, "Return JSON", "edit this", {}, { timeoutMs: 1000 });
    expect(sizes()).toEqual([[other, undefined, undefined]]);
  } finally {
    Object.assign(helper, { model: "answer", pointer: "pointer" });
  }
});

it("starts a cold long turn at 1024 and reuses that runner for its next warm-up and short turn", async () => {
  const base = "http://127.0.0.1:11436";
  const fetch = vi.fn().mockResolvedValue(Response.json({ done: true }));
  vi.stubGlobal("fetch", fetch);
  const system = "The shared prefix";
  const headers = { Authorization: "Bearer test" };
  const signal = new AbortController().signal;
  const long = await prepareLocalChat("lfm3-vl", base, { question: " row".repeat(600), imageCount: 0 }, system, headers, signal);
  expect(long).toEqual({ num_ctx: 8192, num_batch: 1024 });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(localRunnerOptions("lfm3-vl:latest", base)).toEqual(long);
  expect(await prepareLocalChat("lfm3-vl", base, { question: "where?", imageCount: 0 }, system, headers, signal)).toEqual(long);
  expect(fetch).toHaveBeenCalledTimes(2);
  const [url, request] = fetch.mock.calls[0];
  expect(url).toBe(base + "/api/chat");
  expect(request).toMatchObject({ headers, signal });
  expect(JSON.parse(request.body)).toMatchObject({
    options: { ...long, num_predict: 1 }, messages: [{ role: "system", content: system }],
  });
});

it("skips private, compact, and caller prompts even on long turns and invalidates the old prefix", async () => {
  const calls: { messages: { role: string; content: string }[] }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (String(url).endsWith("/api/version")) return Response.json({ version: "0.40.19" });
    const body = JSON.parse(init.body);
    calls.push(body);
    return Response.json({ message: { content: body.stream ? "ok" : "{}" }, done: true });
  }));
  const model = { model: "lfm3-vl", pictures: true };
  const request = { question: "which" + " row".repeat(600), screens: [{ index: 1, width: 512, height: 288 }], images: ["image"], language: "it" };
  const ask = async (extra = {}, shape?: { system: string }) => {
    calls.length = 0;
    for await (const _ of askOllama({ ...request, ...extra }, undefined, model, shape)) { /* drain */ }
    return calls.map(c => c.messages.length);
  };
  const excluded: [{ memory?: string[]; knownTarget?: boolean }, { system: string }?][] = [
    [{ knownTarget: true }], [{}, { system: "caller" }],
  ];
  expect(await ask({ question: "short" })).toEqual([1, 2]);
  for (const [extra, shape] of excluded) {
    expect(await ask(extra, shape)).toEqual([2]);
    expect(await ask({ question: "short" })).toEqual([1, 2]);
    expect(await ask({ question: "short" })).toEqual([2]);
  }
  await localJson(model.model, "whiteboard", "edit", {}, { timeoutMs: 1000 });
  expect(await ask()).toEqual([1, 2]);
});

it("retries a failed local prefix and never pre-reads on a remote Ollama endpoint", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response("busy", { status: 503 }))
    .mockResolvedValueOnce(Response.json({ done: true }));
  vi.stubGlobal("fetch", fetch);
  const prepare = (base: string) => prepareLocalChat("lfm3-vl", base, undefined, "fixed", {}, AbortSignal.timeout(1000));
  await prepare("http://remote.invalid");
  expect(fetch).not.toHaveBeenCalled();
  await prepare("http://localhost:1234");
  await prepare("http://localhost:1234");
  await prepare("http://localhost:1234");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("uses an unused warm prefix for the first long question", async () => {
  const base = "http://localhost:12001";
  const fetch = vi.fn(async () => Response.json({ done: true }));
  vi.stubGlobal("fetch", fetch);
  const prepare = (turn?: { question: string; imageCount: number }) =>
    prepareLocalChat("lfm3-vl", base, turn, "fixed", {}, AbortSignal.timeout(1000));
  await prepare();
  await prepare({ question: "x".repeat(600), imageCount: 0 });
  expect(fetch).toHaveBeenCalledTimes(1);
  await prepare({ question: "x".repeat(600), imageCount: 0 });
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each([[495, 512], [496, 1024]])("sizes %i bytes plus 16 framing tokens", async (length, batch) => {
  const options = await prepareLocalChat("lfm3-vl", `http://localhost:${12002 + length}`,
    { question: "a".repeat(length), imageCount: 0 }, undefined, {}, AbortSignal.timeout(1000));
  expect(options).toMatchObject({ num_batch: batch });
});

it("keeps a user-configured server out of prefix reads even when its address is loopback", async () => {
  const calls: { messages?: unknown[] }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (String(url).endsWith("/api/tags")) return Response.json({ models: [{ name: "lfm3-vl" }] });
    if (String(url).endsWith("/api/version")) return Response.json({ version: "99.0.0" });
    calls.push(JSON.parse(init.body));
    return Response.json({ message: { content: "ok" }, done: true });
  }));
  const at = { base: "http://localhost:12003", headers: {}, server: { id: "own", name: "own" } };
  Object.assign(helper, { model: "lfm3-vl", at });
  const log = vi.fn();
  vi.stubGlobal("__filowPerfLog", log);
  try {
    await warmLocalModel("standard", { readAhead: true, sees: true });
    for await (const part of askOllama({ question: "what?", images: [], screens: [] }, undefined,
      { model: "lfm3-vl", pictures: true, at })) expect(part).toBe("ok");
    expect(calls.map(c => c.messages?.length)).toEqual([undefined, undefined, 2]);
    expect(log.mock.calls.filter(([line]) => /local (dispatch|read)/.test(String(line)))).toEqual([]);
  } finally {
    delete helper.at;
    helper.model = "answer";
  }
});

it("warms a pinned answer server while the local pointer's Ollama is unavailable", async () => {
  const at = { base: "http://remote.invalid", server: { id: "own", name: "own" }, headers: {} };
  const roles = vi.spyOn(roleStore, "readRoles").mockResolvedValue({
    version: 1, pins: { okfilowAnswers: { source: "own", model: "answer", agreed: true } }, servers: [],
  });
  helper.at = at;
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    calls.push(url);
    if (url.endsWith("/api/tags")) throw new TypeError("connection refused");
    return Response.json({ done: true });
  }));
  try {
    expect(await warmLocalModel("standard")).toEqual({ model: "answer", ok: true });
    expect(calls).toEqual(["http://127.0.0.1:11435/api/tags", at.base + "/api/generate"]);
  } finally {
    delete helper.at;
    roles.mockRestore();
  }
});


it("keeps facts on the user turn and still answers after a failed prefix", async () => {
  const calls: { messages: { content: string }[] }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (String(url).endsWith("/api/version")) return Response.json({ version: "99.0.0" });
    const body = JSON.parse(init.body);
    calls.push(body);
    return body.messages.length === 1 ? new Response(null, { status: 503 }) : Response.json({ message: { content: "ok" }, done: true });
  }));
  for await (const part of askOllama({ question: "Which?", memory: ["my private fact"], images: [], screens: [], language: "ja" },
    undefined, { model: "lfm3-vl", pictures: true })) expect(part).toBe("ok");
  expect(calls.map(c => c.messages.length)).toEqual([1, 2]);
  expect(calls[0].messages).toEqual([calls[1].messages[0]]);
  expect(calls[0].messages[0].content).not.toContain("my private fact");
  expect(calls[1].messages[1].content).toContain("my private fact");
});

it("has the small helper read a system prompt alone once, and again only when it changes", async () => {
  vi.stubEnv("BUDDY_LOCAL_MODEL", "");
  helper.model = "lfm3-vl";
  type Sent = { model: string; messages?: Array<{ role: string; content: string }>; options: Record<string, unknown> };
  const calls: Sent[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (String(url).endsWith("/api/version")) return Response.json({ version: "0.40.19" });
    if (String(url).endsWith("/api/tags")) return Response.json({ models: [{ name: "lfm3-vl" }] });
    calls.push(JSON.parse(init.body));
    if (calls.at(-1)?.messages && !JSON.parse(init.body).stream) return Response.json({ message: { content: "{}" } });
    return String(url).endsWith("/api/chat") ? new Response('{"message":{"content":"ok"},"done":true}\n') : Response.json({ done: true });
  }));
  const screens = [{ index: 1, width: 512, height: 288, cursor: true }];
  const ask = async (extra: object = {}) => { for await (const _part of askOllama({ question: "q", images: ["data:image/jpeg;base64,AA=="], screens, language: "it", ...extra }, undefined, { model: "lfm3-vl", pictures: true })) { /* drain */ } };
  try {
    await warmLocalModel("standard", { language: "it", sees: true, readAhead: true });
    const alone = () => calls.filter(c => c.model === "lfm3-vl" && c.messages?.length === 1);
    expect(alone()).toHaveLength(1);
    expect(alone()[0].messages![0].role).toBe("system");
    expect(alone()[0].options).toEqual({ num_ctx: 8192, num_batch: 512, num_predict: 1 });
    await ask();
    await ask({ history: [{ role: "user", text: "a" }, { role: "assistant", text: "b" }] });
    // the warm-up read the same text the questions send: nothing is read ahead again
    expect(alone()).toHaveLength(1);
    const asked = calls.filter(c => (c.messages?.length ?? 0) > 1);
    expect(asked).toHaveLength(2);
    for (const call of asked) expect(call.messages![0].content).toBe(alone()[0].messages![0].content);
    await ask({ memory: ["I am a teacher."] });
    const remembered = calls.at(-1)!.messages!;
    expect(remembered[0]).toEqual(alone()[0].messages![0]);
    expect(remembered.at(-1)!.content).toMatch(/^The user asked you to remember[^]*\n- I am a teacher\.\n\nq/);
    await ask();
    expect(alone()).toHaveLength(1);
    await ask({ language: "en" });
    expect(alone()).toHaveLength(2);
    await localJson("lfm3-vl:latest", "whiteboard", "edit", {}, { timeoutMs: 1000 });
    await ask({ language: "en" });
    expect(alone()).toHaveLength(3);
    // the short known-target prompt is not read ahead
    await ask({ language: "en", knownTarget: true, memory: ["I am a teacher."] });
    expect(calls.at(-1)!.messages![0].content).toContain("I am a teacher.");
    expect(alone()).toHaveLength(3);
  } finally { helper.model = "answer"; }
});

it("starts one prefix when a different question arrives during the idle read", async () => {
  let finish!: (response: Response) => void;
  const fetch = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
  vi.stubGlobal("fetch", fetch);
  const prepare = (system: string, question?: string) => prepareLocalChat("lfm3-vl", "http://localhost:12490",
    question ? { question, imageCount: 0 } : undefined, system, {}, AbortSignal.timeout(1000));
  const pending = prepare("English");
  await prepare("Japanese", "first");
  expect(fetch).toHaveBeenCalledTimes(1);
  finish(Response.json({ done: true }));
  await pending;
  const refresh = prepare("English", "next");
  expect(fetch).toHaveBeenCalledTimes(2);
  finish(Response.json({ done: true }));
  await refresh;
});

it.each([
  [1500, 996, 7, 1], // 511 tokens since the saved checkpoint
  [1500, 996, 8, 2],
  [1500, 995, 7, 2],
  [1500, undefined, 7, 2],
])("reuses the completed checkpoint for prompt %s, cached %s, generated %s", async (prompt, cached, generated, calls) => {
  const fetch = vi.fn(async () => Response.json({ prompt_eval_count: 1000 }));
  vi.stubGlobal("fetch", fetch);
  const base = "http://localhost:12491";
  const prepare = (turn?: LocalChatTurn) => prepareLocalChat("lfm3-vl", base, turn, "shared", {}, AbortSignal.timeout(1000));
  await prepare();
  const turn: LocalChatTurn = { question: "a".repeat(540), imageCount: 0 };
  await prepare(turn);
  turn.completed!(prompt, cached, generated);
  await prepare({ ...turn });
  expect(fetch).toHaveBeenCalledTimes(calls);
});

it("ignores a late checkpoint observation after a different prompt", async () => {
  const fetch = vi.fn(async () => Response.json({ prompt_eval_count: 1000 }));
  vi.stubGlobal("fetch", fetch);
  const base = "http://localhost:12492";
  const prepare = (system: string, turn?: LocalChatTurn) =>
    prepareLocalChat("lfm3-vl", base, turn, system, {}, AbortSignal.timeout(1000));
  await prepare("shared");
  const a: LocalChatTurn = { question: "a".repeat(540), imageCount: 0 };
  await prepare("shared", a);
  await prepare("other", { ...a });
  a.completed!(1500, 996, 7);
  await prepare("shared", { ...a });
  expect(fetch).toHaveBeenCalledTimes(3);
});
