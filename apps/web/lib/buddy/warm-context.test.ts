import { afterEach, expect, it, vi } from "vitest";
import { POST as learn } from "@/app/api/buddy/memory/route";
import { localRunnerOptions, prepareLocalChat } from "./local-runner";
import { localJson } from "@/lib/whiteboard/local";
import { askOllama, warmLocalModel } from "./providers";
vi.mock("@/lib/sysinfo", () => ({
  gpuInfo: async () => ({ kind: "none", vramTotalGb: null }),
  machineInfo: () => ({ ramGb: 16, cores: 8, freeDiskGb: 500, gpu: { kind: "none", vramGb: null } }),
}));
vi.mock("@/lib/decide/clef", () => ({ OLLAMA_URL: () => "http://127.0.0.1:11435", clefTarget: async () => ({ model: null, server: null }) }));
const helper = vi.hoisted(() => ({ model: "answer", pointer: "pointer" }));
vi.mock("@/lib/modelRoles/helper", () => ({ pinHelper: () => ({ ...helper, pictures: true }) }));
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
  try {
    await warmLocalModel("standard");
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
    [{ memory: ["private"] }], [{ knownTarget: true }], [{}, { system: "caller" }],
  ];
  for (const [extra, shape] of excluded) {
    expect(await ask(extra, shape)).toEqual([2]);
    expect(await ask()).toEqual([1, 2]);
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
