import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_GPU, type MachineInfo } from "@filow/core";
import * as sysinfo from "@/lib/sysinfo";
import { NO_LOCAL_HELPER, OLLAMA_TOO_SLOW } from "@/lib/buddy/providers";
import { panelQuestion } from "@/lib/buddy/phoneAsk";
import { BUDDY_LANG_NAMES } from "@/lib/buddy/lang";
import { POST as ask } from "./route";
import { POST as warm } from "../warm/route";

// Review T2 finding 2, end to end on the server: the setup's screen helper is the model the ask
// route sends to Ollama, with or without the picture as the setup says.
const realFetch = globalThis.fetch;
const shot = { images: ["data:image/jpeg;base64,YQ=="], screens: [{ index: 1, width: 10, height: 10, cursor: true }] };
const request = (body: unknown) => new Request("http://unit.invalid/api/buddy/ask", { method: "POST", body: JSON.stringify(body) });
let chats: Array<{ model: string; messages: Array<{ role: string; content: string; images?: string[] }> }>;
let loads: string[];
let aheads: typeof chats;

const machine = (ramGb: number, cores: number, gpu: MachineInfo["gpu"] = { kind: "none", vramGb: null }) => {
  vi.spyOn(sysinfo, "machineInfo").mockReturnValue({ ramGb, cores, gpu, freeDiskGb: 500 });
};

beforeEach(() => {
  for (const [k, v] of Object.entries({ ACCESS_PASSWORD: "", FILOW_OFFLINE: "1", OLLAMA_URL: "http://127.0.0.1:11434", BUDDY_LOCAL_MODEL: "" })) vi.stubEnv(k, v);
  (globalThis as typeof globalThis & { filowScreenBatches?: Map<string, unknown> }).filowScreenBatches?.clear();
  vi.spyOn(sysinfo, "detectedGpu").mockResolvedValue(NO_GPU);
  vi.spyOn(sysinfo, "powerSaverActive").mockResolvedValue(false);
  chats = [];
  loads = [];
  aheads = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).endsWith("/api/tags")) return Response.json({ models: [{ name: "gemma4:e2b" }, { name: "lfm3-vl:latest" }, { name: "qwen3-vl:2b" }, { name: "qwen3-vl:8b" }] });
    if (String(url).endsWith("/api/generate")) {
      const load = JSON.parse(String(init?.body));
      expect(load).not.toHaveProperty("prompt");
      expect(load).not.toHaveProperty("system");
      loads.push(load.model);
      return Response.json({});
    }
    if (String(url).endsWith("/api/chat")) {
      const chat = JSON.parse(String(init?.body));
      // the small helper first reads its system prompt alone (local-runner.ts): no question, no picture
      if (chat.messages.length === 1) { expect(chat.messages[0]).toEqual({ role: "system", content: expect.any(String) }); aheads.push(chat); }
      else chats.push(chat);
      return new Response('{"message":{"content":"It saves the file."},"done":true}\n');
    }
    throw new Error(`unexpected ${url}`);
  }));
  vi.spyOn(sysinfo, "gpuInfo").mockResolvedValue({ name: "", kind: "none", vramTotalGb: null, vramUsedGb: null, sharedUsedGb: null, utilPct: null, source: "none" });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("OK Filow asks the screen helper of the setup", () => {
  it("a configured cloud model still requires the presenter's choice before the first practice question", async () => {
    vi.stubEnv("FILOW_OFFLINE", "");
    vi.stubEnv("OPENROUTER_API_KEY", "fixture-only");
    vi.stubEnv("BUDDY_CLOUD_MODEL", "openai/test-model");
    const res = await ask(request({ question: "Where is Save practice?", provider: "cloud", sees: false }));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "consent_required", recipient: { names: ["OpenRouter", "OpenAI"] } });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("Lite at 8 GB with Gemma installed: the small model, from text, and no picture leaves for the model", async () => {
    machine(8, 4);
    const res = await ask(request({ question: "what does this do?", ...shot, provider: "local" }));
    expect(await res.text()).toBe("It saves the file.");
    expect(res.headers.get("X-Buddy-Sees")).toBe("text");
    expect(chats).toHaveLength(1);
    expect(chats[0].model).toBe("lfm3-vl");
    // a local model is never left to think on its own: hidden reasoning eats the answer's tokens and the reply comes back empty
    expect((chats[0] as { think?: unknown }).think).toBe(false);
    expect(chats[0].messages.at(-1)?.images).toEqual([]);
    expect(chats[0].messages[0].content).toMatch(/cannot see the screen/);
  });

  it("Lite at 6 GB: the 1.5 GB model it downloaded is the one called (it used to ask for Gemma 4 E4B)", async () => {
    machine(6, 2);
    await (await ask(request({ question: "q", ...shot, provider: "local" }))).text();
    expect(chats[0].model).toBe("lfm3-vl");
    // a local model is never left to think on its own: hidden reasoning eats the answer's tokens and the reply comes back empty
    expect((chats[0] as { think?: unknown }).think).toBe(false);
  });

  it("Balanced pinned by the user: the same model reads the picture", async () => {
    machine(8, 4);
    const res = await ask(request({ question: "q", ...shot, provider: "local", setup: "standard" }));
    await res.text();
    expect(res.headers.get("X-Buddy-Sees")).toBe("screen");
    expect(chats[0].model).toBe("lfm3-vl");
    // a local model is never left to think on its own: hidden reasoning eats the answer's tokens and the reply comes back empty
    expect((chats[0] as { think?: unknown }).think).toBe(false);
    expect(chats[0].messages.at(-1)?.images).toHaveLength(1);
  });

  it("Best quality: Qwen3-VL 2B with the picture", async () => {
    machine(32, 16, { kind: "discrete", vramGb: 8 });
    await (await ask(request({ question: "q", ...shot, provider: "local" }))).text();
    expect(chats[0].model).toBe("qwen3-vl:2b");
  });

  it("under 6 GB: refused in plain words before anything is sent, and nothing is loaded", async () => {
    machine(4, 2);
    const res = await ask(request({ question: "q", ...shot, provider: "local" }));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe(NO_LOCAL_HELPER);
    expect(chats).toHaveLength(0);
    expect(await (await warm(new Request("http://unit.invalid/api/buddy/warm", { method: "POST", body: "{}" }))).json()).toEqual({ model: null, ok: false });
    expect(loads).toEqual([]);
  });

  // seen in the packaged E2E: Clef pinned on the 8 GB card held the answer past the 3-minute limit,
  // and the bubble said Ollama was not running
  it("an answer held past the time limit says Ollama is busy, not that it is missing", async () => {
    machine(8, 4);
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).endsWith("/api/tags")) return Response.json({ models: [] });
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    }));
    const text = await (await ask(request({ question: "q", ...shot, provider: "local" }))).text();
    expect(text).toContain(OLLAMA_TOO_SLOW);
    expect(text).not.toMatch(/not running/);
  });

  it.each([
    { sees: false }, { displayCount: 2 }, { onBattery: true }, { displayCount: undefined },
    { sees: undefined, setup: "lite" }, { saver: true },
  ])("does not schedule a prefix for %j", async override => {
    machine(8, 4);
    if ("saver" in override) vi.mocked(sysinfo.powerSaverActive).mockResolvedValue(true);
    await warm(request({ setup: "standard", language: "en", sees: true, onBattery: false, displayCount: 1, ...override }));
    expect(aheads).toEqual([]);
  });

  it("waits for a refused loopback connection before loading and reading the prompt once", async () => {
    machine(8, 2);
    const paths: string[] = [];
    const server = createServer((req, res) => {
      paths.push(req.url!);
      req.resume();
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(req.url === "/api/tags" ? { models: [{ name: "lfm3-vl" }] } : { done: true }));
    });
    // Reserve a loopback port, then close it to reproduce Ollama's startup window.
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    await new Promise<void>(resolve => server.close(() => resolve()));
    vi.stubEnv("OLLAMA_URL", `http://127.0.0.1:${port}`);
    let refused = 0;
    let start: ReturnType<typeof setTimeout> | undefined;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) => {
      try { return await realFetch(...args); }
      catch (error) {
        if ((error as { cause?: { code?: string } }).cause?.code === "ECONNREFUSED") {
          refused++;
          start ??= setTimeout(() => server.listen(port, "127.0.0.1"), 100);
        }
        throw error;
      }
    });
    try {
      const res = await warm(request({ setup: "standard", sees: true, onBattery: false, displayCount: 1 }));
      expect(refused).toBeGreaterThan(0);
      expect(await res.json()).toMatchObject({ model: "lfm3-vl", ok: true });
      expect(paths.filter(p => p !== "/api/tags")).toEqual(["/api/generate", "/api/chat"]);
    } finally {
      clearTimeout(start);
      if (server.listening) {
        server.closeAllConnections();
        await new Promise<void>(resolve => server.close(() => resolve()));
      }
    }
  });

  it("cancels the startup backoff on key-down without loading a model", async () => {
    machine(8, 2);
    const controller = new AbortController();
    let probes = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      expect(url).toMatch(/\/api\/tags$/);
      probes++;
      if (probes === 1) setTimeout(() => controller.abort(), 20);
      throw new TypeError("connection refused");
    });
    const res = await warm(new Request(request({ setup: "standard" }), { signal: controller.signal }));
    expect(await res.json()).toEqual({ model: null, ok: false });
    expect(probes).toBe(1);
  });


  it("reads the prefix once on two processors", async () => {
    vi.stubEnv("FILOW_QA_HARDWARE", "ramGb=8,cores=2,gpu=none");
    machine(8, 2);
    await warm(request({ setup: "standard", language: "en", sees: true, onBattery: false, displayCount: 1 }));
    expect(aheads).toHaveLength(1);
  });

  it.each([
    ["none", false], ["integrated", false], ["discrete", false], ["discrete", true],
  ] as const)("uses Ollama offload on %s (%s) for idle and per-question reads", async (kind, ollama) => {
    machine(8, 4);
    vi.mocked(sysinfo.detectedGpu).mockResolvedValue({ ...NO_GPU, kind, ollama });
    const gpu = await sysinfo.gpuInfo();
    vi.mocked(sysinfo.gpuInfo).mockResolvedValue({ ...gpu, kind, ollama });
    // Change the language between calls so neither path can reuse the other's prefix.
    await warm(request({ setup: "standard", language: "en", sees: true, onBattery: false, displayCount: 1 }));
    expect(aheads).toHaveLength(ollama ? 0 : 1);
    await (await ask(request({ question: "q", language: "it", ...shot, setup: "standard", provider: "local" }))).text();
    expect(chats).toHaveLength(1);
    expect(aheads).toHaveLength(ollama ? 0 : 2);
  });

  it("propagates an incoming abort through the warm route to the pending Ollama read", async () => {
    machine(8, 4);
    const normalFetch = fetch;
    const controller = new AbortController();
    let reading!: (signal: AbortSignal) => void;
    const started = new Promise<AbortSignal>(resolve => { reading = resolve; });
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      if (!url.endsWith("/api/chat")) return normalFetch(url, init);
      const signal = init.signal!;
      reading(signal);
      return new Promise<Response>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    });
    const pending = warm(new Request(request({ setup: "standard", language: "ja", sees: true, onBattery: false, displayCount: 1 }), { signal: controller.signal }));
    const ollama = await started;
    controller.abort();
    expect(ollama.aborted).toBe(true);
    await pending;
  });

  it.each(["en", "it", "ru", "ro", "ja"] as const)("warms the exact first screen question in %s", async language => {
    machine(8, 4);
    await warm(new Request("http://unit.invalid/api/buddy/warm", { method: "POST", body: JSON.stringify({ setup: "auto", language, sees: true, displayCount: 1, onBattery: false }) }));
    expect(loads).toEqual(["lfm3-vl"]);
    // then the system prompt the first question is expected to have, alone: nothing of the user's leaves the panel
    expect(aheads).toHaveLength(1);
    expect(aheads[0].messages[0].content).toMatch(/^You are OK Filow/);
    expect(chats).toHaveLength(0);
    await (await ask(request({ ...panelQuestion("presenter", "?", "", language), ...shot, sees: true, provider: "local" }))).text();
    expect(chats).toHaveLength(1);
    expect(chats[0].messages[0].content).toContain(`Answer in ${BUDDY_LANG_NAMES[language]}.`);
    expect(aheads.map(c => c.messages)).toEqual([[chats[0].messages[0]]]);
  });
});
// Version rejection is covered with real HTTP fakes in ollama-runtime.test.ts.
vi.mock("@/../desktop/ollama-runtime", async (original) => ({ ...await original<object>(), checkRuntime: async () => ({ state: "ready" }) }));
