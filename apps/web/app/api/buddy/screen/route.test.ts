import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as sysinfo from "@/lib/sysinfo";
import { GET } from "./route";

// The test VM, 4 Dec: 8 GB, 2 cores, no GPU, 4.7 GB free, lfm3-vl installed and answering. The route
// said "none" (no local model fits) because it counted the installed model as a download of 1.5 GB
// plus the 4 GB spare. The panel then sent pictures with plain questions and none with screen questions.
describe("/api/buddy/screen", () => {
  let tags: (() => Response) | null;
  beforeEach(() => {
    for (const [k, v] of Object.entries({ ACCESS_PASSWORD: "", FILOW_OFFLINE: "1", OLLAMA_URL: "http://127.0.0.1:11434", BUDDY_LOCAL_MODEL: "" })) vi.stubEnv(k, v);
    tags = () => Response.json({ models: [{ name: "lfm3-vl:latest" }] });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).endsWith("/api/tags") && tags) return tags();
      throw new Error(`unreachable ${url}`);
    }));
    vi.spyOn(sysinfo, "gpuInfo").mockResolvedValue({ name: "", kind: "none", vramTotalGb: null, vramUsedGb: null, sharedUsedGb: null, utilPct: null, source: "none" });
    vi.spyOn(sysinfo, "machineInfo").mockImplementation((_gpu, installed) => ({ ramGb: 8, cores: 2, gpu: { kind: "none", vramGb: null }, freeDiskGb: 4.7, installed }));
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  const mode = async (setup = "auto") => ((await (await GET(new Request(`http://unit.invalid/api/buddy/screen?setup=${setup}`))).json()) as { local: string | null }).local;

  it("a model already installed needs no free disk: the light setup answers from the words", async () => {
    expect(await mode()).toBe("text");
    // the user's own setup choice still decides
    expect(await mode("standard")).toBe("picture");
  });

  it("with Ollama out of reach (still starting) a lack of disk is not known: unknown, not none", async () => {
    tags = null;
    expect(await mode()).toBeNull();
  });

  it("Ollama answers and the model is not installed: a small disk is known, none", async () => {
    tags = () => Response.json({ models: [] });
    expect(await mode()).toBe("none");
  });

  it("too little memory is known without Ollama: none", async () => {
    tags = null;
    vi.mocked(sysinfo.machineInfo).mockImplementation((_gpu, installed) => ({ ramGb: 4, cores: 2, gpu: { kind: "none", vramGb: null }, freeDiskGb: 4.7, installed }));
    expect(await mode()).toBe("none");
  });
});
