import { afterEach, expect, it, vi } from "vitest";
import { askOllama, warmLocalModel } from "./providers";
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
  expect(mine).toHaveLength(2);
  expect(mine[0].options).toEqual({ num_ctx: 8192, num_batch: 512 });
  expect(mine[1].options).toMatchObject(mine[0].options);
  // the pointing model is another runner: its options stay as they were
  expect(calls.find(c => c.model === "pointer")!.options).toEqual({ num_ctx: 8192 });
});
