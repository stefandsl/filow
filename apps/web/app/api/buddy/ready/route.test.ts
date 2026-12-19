import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as sysinfo from "@/lib/sysinfo";
import type { Ready } from "@/lib/buddy/modelOffer";
import { GET } from "./route";

describe("/api/buddy/ready", () => {
  let tags: (() => Response) | null;
  const asked: string[] = [];
  const machine = (ramGb: number, freeDiskGb: number) =>
    vi.spyOn(sysinfo, "machineInfo").mockImplementation((_gpu, installed) => ({ ramGb, cores: 2, gpu: { kind: "none", vramGb: null }, freeDiskGb, installed }));
  beforeEach(() => {
    for (const [k, v] of Object.entries({ ACCESS_PASSWORD: "", FILOW_OFFLINE: "", OLLAMA_URL: "http://127.0.0.1:11434", BUDDY_LOCAL_MODEL: "", OPENROUTER_API_KEY: "", FREELLMAPI_API_KEY: "", FREELLMAPI_BASE_URL: "" })) vi.stubEnv(k, v);
    tags = () => Response.json({ models: [{ name: "lfm3-vl:latest" }] });
    asked.length = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      asked.push(String(url));
      if (String(url).endsWith("/api/tags") && tags) return tags();
      throw new Error(`unreachable ${url}`);
    }));
    vi.spyOn(sysinfo, "gpuInfo").mockResolvedValue({ name: "", kind: "none", vramTotalGb: null, vramUsedGb: null, sharedUsedGb: null, utilPct: null, source: "none" });
    machine(8, 100);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  const ready = async () => (await (await GET(new Request("http://unit.invalid/api/buddy/ready?setup=auto"))).json()) as Ready;

  it("the model is installed and no key is there: only this PC can answer", async () => {
    expect(await ready()).toEqual({ local: true, freellm: false, cloud: false });
  });

  it("the model is not downloaded yet", async () => {
    tags = () => Response.json({ models: [{ name: "other:1b" }] });
    expect((await ready()).local).toBe("download");
  });

  it("too little memory, and too little disk, are said as such", async () => {
    tags = () => Response.json({ models: [] });
    machine(4, 100);
    expect((await ready()).local).toBe("memory");
    machine(8, 4.7);
    expect((await ready()).local).toBe("disk");
  });

  it("with Ollama silent nothing is known about the download or the disk", async () => {
    tags = null;
    expect((await ready()).local).toBeNull();
    machine(8, 4.7);
    expect((await ready()).local).toBeNull();
  });

  it("says that a key is there, never the key, and asks only Ollama", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "sk-unit-1");
    vi.stubEnv("FREELLMAPI_API_KEY", "unit-2");
    const got = await ready();
    expect(got).toEqual({ local: true, freellm: true, cloud: true });
    expect(new Set(asked)).toEqual(new Set(["http://127.0.0.1:11434/api/tags"]));
  });

  it("needs the engine token when a password is set", async () => {
    vi.stubEnv("ACCESS_PASSWORD", "unit");
    expect((await GET(new Request("http://unit.invalid/api/buddy/ready"))).status).toBe(401);
  });
});
