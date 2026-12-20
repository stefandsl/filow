import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as translate } from "./script/translate/route";
import { POST as buddyAsk } from "./buddy/ask/route";
import { POST as vision } from "./vision/route";
import { POST as elevenlabsToken } from "./stt/elevenlabs-token/route";
import { POST as localPull } from "./local/pull/route";
import { buddyCloudRecipient } from "@/lib/buddy/providers";
import { consentKey } from "@/lib/buddy/outbound";
import { installOfflineGuard, isAllowedOfflineUrl, isOfflineError, OfflineError, uninstallOfflineGuard } from "@/lib/offlineGuard";
import { register as registerInstrumentation } from "@/instrumentation";

type StartedServer = {
  url: string;
  port: number;
  hits: number;
  reset(): void;
  close(): Promise<void>;
};

function startServer(handler: http.RequestListener): Promise<StartedServer> {
  return new Promise((resolve, reject) => {
    let hits = 0;
    const sockets = new Set<net.Socket>();
    const server = http.createServer((req, res) => {
      hits++;
      handler(req, res);
    });
    server.on("connection", (s) => {
      sockets.add(s);
      s.on("close", () => sockets.delete(s));
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as net.AddressInfo;
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        port: addr.port,
        get hits() { return hits; },
        reset() { hits = 0; },
        close() {
          for (const s of sockets) s.destroy();
          return new Promise<void>((done) => server.close(() => done()));
        },
      });
    });
  });
}

describe("server-process offline guard", () => {
  let cloud: StartedServer;
  let ollama: StartedServer;
  let pii: StartedServer;
  let tempDir: string;
  let releasePii: (() => void) | null = null;
  let piiEntered: (() => void) | null = null;
  let releaseOllama: (() => void) | null = null;
  let ollamaEntered: (() => void) | null = null;
  let cloudStreamClosed: (() => void) | null = null;
  let cloudMode: "json" | "stream" = "json";
  let ollamaMode: "chat" | "redirect-remote" | "redirect-cloud" = "chat";

  beforeAll(async () => {
    const base = path.resolve("tmp/test");
    fs.mkdirSync(base, { recursive: true });
    tempDir = fs.mkdtempSync(path.join(base, "offline-guard-"));
    cloud = await startServer((req, res) => {
      if (cloudMode === "stream") {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "First part. " } }] })}\n\n`);
        const timer = setInterval(() => {
          if (!res.writableEnded) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "More. " } }] })}\n\n`);
        }, 40);
        const done = () => {
          clearInterval(timer);
          cloudStreamClosed?.();
        };
        req.on("close", done);
        res.on("close", done);
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        model: "google/gemini-2.5-flash-lite",
        choices: [{ message: { content: "# Introduzione\n- Ciao a tutti" } }],
        usage: { cost: 0 },
      }));
    });

    ollama = await startServer((req, res) => {
      if (ollamaMode === "redirect-remote") {
        res.writeHead(302, { Location: "https://remote.example.invalid/leak" });
        res.end();
        return;
      }
      if (ollamaMode === "redirect-cloud") {
        res.writeHead(302, { Location: `${cloud.url}/chat/completions` });
        res.end();
        return;
      }
      if (req.url === "/api/tags") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ models: [{ name: "gemma4:e2b", digest: "sha256:test" }] }));
        return;
      }
      if (req.url === "/api/chat") {
        ollamaEntered?.();
        const finish = () => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({
            done: true,
            message: { content: JSON.stringify({ l1: "Introduzione", l2: "Ciao a tutti" }) },
          }));
        };
        if (releaseOllama) {
          const prev = releaseOllama;
          releaseOllama = () => { prev(); finish(); };
        } else {
          finish();
        }
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end("{}");
    });

    pii = await startServer((req, res) => {
      if (req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (req.url === "/analyze") {
        piiEntered?.();
        const finish = () => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ anonymized: "# Intro\n- Hello everyone", mapping: {} }));
        };
        if (releasePii) {
          const prev = releasePii;
          releasePii = () => { prev(); finish(); };
        } else {
          finish();
        }
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });

  afterAll(async () => {
    uninstallOfflineGuard();
    await Promise.all([cloud.close(), ollama.close(), pii.close()]);
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    cloud.reset();
    ollama.reset();
    pii.reset();
    cloudMode = "json";
    ollamaMode = "chat";
    releasePii = null;
    piiEntered = null;
    releaseOllama = null;
    ollamaEntered = null;
    cloudStreamClosed = null;
    for (const [k, v] of Object.entries({
      ACCESS_PASSWORD: "",
      FILOW_OFFLINE: "",
      PII_GUARD: "on",
      PII_SERVER_URL: pii.url,
      OPENROUTER_API_KEY: "test-key",
      OPENROUTER_BASE_URL: cloud.url,
      OPENROUTER_FALLBACK_MODELS: "",
      OPENROUTER_GENERATE_MODEL: "",
      OPENROUTER_GENERATE_VISION_MODEL: "",
      OPENROUTER_VISION_MODEL: "",
      BUDDY_CLOUD_MODEL: "",
      BUDDY_LOCAL_MODEL: "gemma4:e2b",
      OLLAMA_URL: ollama.url,
      FILOW_SCRIPT: path.join(tempDir, "script.md"),
      ELEVENLABS_API_KEY: "test-key",
      FREELLMAPI_BASE_URL: "http://localhost:3001/v1",
      FREELLMAPI_API_KEY: "test-key",
    })) vi.stubEnv(k, v);
    installOfflineGuard();
  });

  afterEach(() => {
    uninstallOfflineGuard();
    vi.unstubAllEnvs();
  });

  it("blocks a request held before its send step when Offline turns on and returns the existing offline response", async () => {
    const guard = installOfflineGuard();
    const entered = new Promise<void>((r) => { piiEntered = r; });
    releasePii = () => {};

    const pending = translate(new Request("http://127.0.0.1:4799/api/script/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-filow-consent": "script:openrouter/anthropic" },
      body: JSON.stringify({ text: "# Intro\n- Hello everyone", to: "it", provider: "cloud" }),
    }));

    await entered;
    vi.stubEnv("FILOW_OFFLINE", "1");
    guard.enforceOffline();
    releasePii?.();

    const res = await pending;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ unavailable: "disabled", model: "offline", cost: 0 });
    expect(cloud.hits).toBe(0);
  });

  it("aborts a cloud request already streaming when Offline turns on and shows the offline message", async () => {
    const guard = installOfflineGuard();
    cloudMode = "stream";
    const closed = new Promise<void>((r) => { cloudStreamClosed = r; });

    const res = await buddyAsk(new Request("http://127.0.0.1:4799/api/buddy/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-filow-consent": consentKey("ask", buddyCloudRecipient()) },
      body: JSON.stringify({ question: "What is this?", provider: "cloud", sees: false, images: [], screens: [] }),
    }));
    expect(res.status).toBe(200);
    const reader = res.body!.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toContain("First part.");

    vi.stubEnv("FILOW_OFFLINE", "1");
    guard.enforceOffline();

    let tail = "";
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      tail += new TextDecoder().decode(next.value);
    }
    await closed;
    expect(tail).toContain("[ERROR]");
    expect(tail.toLowerCase()).toContain("offline");
    expect(tail).not.toMatch(/fetch failed|terminated|ECONN|AbortError/i);
  });

  it("lets a local Ollama request in flight finish when Offline turns on", async () => {
    const guard = installOfflineGuard();
    const entered = new Promise<void>((r) => { ollamaEntered = r; });
    releaseOllama = () => {};

    const pending = translate(new Request("http://127.0.0.1:4799/api/script/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "# Intro\n- Hello everyone", to: "it", provider: "local" }),
    }));

    await entered;
    vi.stubEnv("FILOW_OFFLINE", "1");
    guard.enforceOffline();
    releaseOllama?.();

    const res = await pending;
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ where: "local", structureKept: true, untranslated: 0 });
  });

  it("allows cloud requests again once Offline turns off", async () => {
    vi.stubEnv("PII_GUARD", "off");
    vi.stubEnv("FILOW_OFFLINE", "1");
    const blocked = await translate(new Request("http://127.0.0.1:4799/api/script/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-filow-consent": "script:openrouter/anthropic" },
      body: JSON.stringify({ text: "# Intro\n- Hello everyone", to: "it", provider: "cloud" }),
    }));
    expect(await blocked.json()).toEqual({ unavailable: "disabled", model: "offline", cost: 0 });
    expect(cloud.hits).toBe(0);

    vi.stubEnv("FILOW_OFFLINE", "");
    const ok = await translate(new Request("http://127.0.0.1:4799/api/script/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-filow-consent": "script:openrouter/anthropic" },
      body: JSON.stringify({ text: "# Intro\n- Hello everyone", to: "it", provider: "cloud" }),
    }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ where: "openrouter", structureKept: true });
    expect(cloud.hits).toBe(1);
  });

  it("refuses a redirect from local Ollama to a remote or cloud host while Offline is on", async () => {
    vi.stubEnv("FILOW_OFFLINE", "1");
    ollamaMode = "redirect-remote";
    await expect(fetch(`${ollama.url}/api/chat`)).rejects.toSatisfy((err: unknown) => isOfflineError(err));

    ollamaMode = "redirect-cloud";
    await expect(fetch(`${ollama.url}/api/chat`)).rejects.toSatisfy((err: unknown) => isOfflineError(err));
    expect(cloud.hits).toBe(0);
  });

  it("works in a non-Electron server via Next instrumentation when FILOW_OFFLINE=1", async () => {
    uninstallOfflineGuard();
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("FILOW_OFFLINE", "1");
    await registerInstrumentation();

    await expect(fetch(`${cloud.url}/chat/completions`)).rejects.toBeInstanceOf(OfflineError);
    expect(cloud.hits).toBe(0);
    const localRes = await fetch(`${ollama.url}/api/tags`);
    expect(localRes.ok).toBe(true);

    // Also covers http.request and token/vision/pull routes with existing offline replies.
    await expect(new Promise((resolve, reject) => {
      const req = http.get(`${cloud.url}/chat/completions`, resolve);
      req.on("error", reject);
    })).rejects.toSatisfy((err: unknown) => isOfflineError(err));
    const tok = await elevenlabsToken(new Request("http://127.0.0.1:4799/api/stt/elevenlabs-token", { method: "POST" }));
    expect(await tok.json()).toEqual({ unavailable: "disabled" });
    const vis = await vision(new Request("http://127.0.0.1:4799/api/vision", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: "data:image/jpeg;base64,YQ==", source: "screen" }),
    }));
    expect(await vis.json()).toMatchObject({ model: "offline", summary: { unavailable: "disabled" } });
    const pull = await localPull(new Request("http://127.0.0.1:4799/api/local/pull", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "lfm3-vl" }),
    }));
    expect(pull.status).toBe(409);
  });

  it("matches the existing destination rule for Ollama, model servers, FreeLLMAPI and LAN IP", () => {
    const env = {
      FILOW_OFFLINE: "1",
      OLLAMA_URL: "http://127.0.0.1:11434",
      PORT: "4747",
      SESSION_PORT: "4748",
      FILOW_LAN_IP: "192.168.1.10",
    };
    expect(isAllowedOfflineUrl("http://127.0.0.1:11434/api/chat", env)).toBe(true);
    expect(isAllowedOfflineUrl("http://localhost:11434/api/tags", env)).toBe(true);
    expect(isAllowedOfflineUrl("http://127.0.0.1:4747/api/stt/status", env)).toBe(true);
    expect(isAllowedOfflineUrl("http://192.168.1.10:4748/health", env)).toBe(true);
    expect(isAllowedOfflineUrl("http://127.0.0.1:11434/api/pull", env)).toBe(false);
    expect(isAllowedOfflineUrl("http://192.168.1.20:11434/api/chat", env)).toBe(false);
    expect(isAllowedOfflineUrl("http://localhost:3001/v1/chat/completions", env)).toBe(false);
    expect(isAllowedOfflineUrl("https://openrouter.ai/api/v1/chat/completions", env)).toBe(false);
    // an Ollama the user set up on another computer stays allowed, at exactly that address
    const lan = { ...env, OLLAMA_URL: "http://192.168.1.50:11434" };
    expect(isAllowedOfflineUrl("http://192.168.1.50:11434/api/chat", lan)).toBe(true);
    expect(isAllowedOfflineUrl("http://192.168.1.50:11434/api/pull", lan)).toBe(false);
    expect(isAllowedOfflineUrl("https://192.168.1.50:11434/api/chat", lan)).toBe(false);
    expect(isAllowedOfflineUrl("http://192.168.1.50:8080/api/chat", lan)).toBe(false);
    expect(isAllowedOfflineUrl("http://192.168.1.51:11434/api/chat", lan)).toBe(false);
    expect(isAllowedOfflineUrl("http://127.0.0.1:11434/api/chat", lan)).toBe(false);
    expect(isAllowedOfflineUrl("http://my-pc:11434/api/chat", { ...env, OLLAMA_URL: "http://my-pc:11434/" })).toBe(true);
  });
});
