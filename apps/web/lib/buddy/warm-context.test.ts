import { afterEach, expect, it, vi } from "vitest";
import { askOllama, forgetSystemAhead, warmLocalModel } from "./providers";
vi.mock("@/lib/sysinfo", () => ({
  gpuInfo: async () => ({ kind: "none", vramTotalGb: null }),
  machineInfo: () => ({ ramGb: 16, cores: 8, freeDiskGb: 500, gpu: { kind: "none", vramGb: null } }),
}));
vi.mock("@/lib/decide/clef", () => ({ OLLAMA_URL: () => "http://127.0.0.1:11435", clefTarget: async () => ({ model: null, server: null }) }));
const helper = vi.hoisted(() => ({ model: "answer" }));
vi.mock("@/lib/modelRoles/helper", () => ({ pinHelper: () => ({ model: helper.model, pictures: true, pointer: "pointer" }) }));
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
// X-19-1: the small helper re-read about 1000 tokens per question at Ollama's default batch.
it.each(["lfm3-vl", "lfm3-vl:latest"])("gives %s the same smaller batch in its warm-up and in a question, so Ollama keeps one runner", async small => {
  vi.stubEnv("BUDDY_LOCAL_MODEL", "");
  helper.model = small;
  const calls: Array<{ model: string; messages?: unknown; options: Record<string, unknown> }> = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (String(url).endsWith("/api/version")) return Response.json({ version: "0.40.19" });
    if (String(url).endsWith("/api/tags")) return Response.json({ models: [{ name: "lfm3-vl" }] });
    calls.push(JSON.parse(init.body));
    return String(url).endsWith("/api/chat") ? new Response('{"message":{"content":"ok"},"done":true}\n') : Response.json({ done: true });
  }));
  try {
    await warmLocalModel("standard");
    for await (const _part of askOllama({ question: "q", images: [], screens: [] }, undefined, { model: small, pictures: false })) { /* drain */ }
  } finally { helper.model = "answer"; }
  const mine = calls.filter(c => c.model === small);
  // load, the expected system prompt alone, the question's own system prompt alone (it differs: no screen), the question
  expect(mine).toHaveLength(4);
  expect(mine[0].options).toEqual({ num_ctx: 8192, num_batch: 512 });
  for (const call of mine.slice(1)) expect(call.options).toMatchObject(mine[0].options);
  // the pointing model is another runner: its options stay as they were
  expect(calls.find(c => c.model === "pointer")!.options).toEqual({ num_ctx: 8192 });
});
// X-19-1: the engine goes back only to the end of a request, so the system prompt is first sent alone.
it("has the small helper read a system prompt alone once, and again only when it changes", async () => {
  vi.stubEnv("BUDDY_LOCAL_MODEL", "");
  helper.model = "lfm3-vl";
  type Sent = { model: string; messages?: Array<{ role: string; content: string }>; options: Record<string, unknown> };
  const calls: Sent[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (String(url).endsWith("/api/version")) return Response.json({ version: "0.40.19" });
    if (String(url).endsWith("/api/tags")) return Response.json({ models: [{ name: "lfm3-vl" }] });
    calls.push(JSON.parse(init.body));
    return String(url).endsWith("/api/chat") ? new Response('{"message":{"content":"ok"},"done":true}\n') : Response.json({ done: true });
  }));
  const screens = [{ index: 1, width: 512, height: 288, cursor: true }];
  const ask = async (extra: object = {}) => { for await (const _part of askOllama({ question: "q", images: ["data:image/jpeg;base64,AA=="], screens, language: "it", ...extra }, undefined, { model: "lfm3-vl", pictures: true })) { /* drain */ } };
  try {
    await warmLocalModel("standard", { language: "it", sees: true });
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
    // a remembered fact goes with the question: the system prompt stays the text that was read ahead
    await ask({ memory: ["I am a teacher."] });
    const remembered = calls.at(-1)!.messages!;
    expect(remembered[0].content).toBe(alone()[0].messages![0].content);
    expect(remembered[0].content).not.toContain("teacher");
    expect(remembered.at(-1)!.content).toMatch(/^The user asked you to remember[^]*\n- I am a teacher\.\n\nq/);
    await ask();
    expect(alone()).toHaveLength(1);
    await ask({ language: "en" });
    expect(alone()).toHaveLength(2);
    // the whiteboard asked this model something of its own in between
    forgetSystemAhead(undefined, "lfm3-vl:latest");
    await ask({ language: "en" });
    expect(alone()).toHaveLength(3);
    // the short known-target prompt is not read ahead, and keeps the fact in its system prompt
    await ask({ language: "en", knownTarget: true, memory: ["I am a teacher."] });
    expect(alone()).toHaveLength(3);
    expect(calls.at(-1)!.messages![0].content).toContain("I am a teacher.");
  } finally { helper.model = "answer"; }
});
it("still answers when the small helper cannot read the system prompt ahead", async () => {
  vi.stubEnv("BUDDY_LOCAL_MODEL", "");
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (String(url).endsWith("/api/version")) return Response.json({ version: "0.40.19" });
    if (String(url).endsWith("/api/tags")) return Response.json({ models: [{ name: "lfm3-vl" }] });
    const body = JSON.parse(init.body) as { messages: unknown[] };
    return body.messages.length === 1 ? new Response("no", { status: 500 }) : new Response('{"message":{"content":"ok"},"done":true}\n');
  }));
  const parts: string[] = [];
  for await (const part of askOllama({ question: "another q", images: [], screens: [], language: "ro" }, undefined, { model: "lfm3-vl", pictures: false })) parts.push(part);
  expect(parts.join("")).toBe("ok");
});
