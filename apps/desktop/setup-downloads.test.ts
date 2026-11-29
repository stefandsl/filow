import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { offerGb } from "./welcome-flow";

const { quoteSetup, totalBytes, runQueue, pullModel } = createRequire(import.meta.url)("./setup-downloads.js");
const blob = (id: string, size: number) => ({ digest: "sha256:" + id.repeat(64), size });
const layers = [blob("1", 120_000_000), blob("2", 50_000_000)], config = blob("3", 256);
const sizes = { speechBytes: 475271763, cleanupBytes: 484219808 };
const hardware = {
  ...sizes, catalog: { helper: { ollama: true }, writer: { ollama: true } }, installerUrl: "installer",
  hasBlob: (digest: string) => digest === layers[1].digest,
  request: async (url: string) => url === "installer" ? new Response(null, { headers: { "content-length": "320000000" } }) :
    Response.json({ layers: url.includes("writer") ? [...layers, blob("4", 900000000)] : layers, config }),
};

describe("accepted desktop setup", () => {
  it("ships a positive offline size for every Ollama asset", async () => {
    const { CATALOG, OLLAMA_DOWNLOADS } = createRequire(import.meta.url)("./localai.js");
    const names = Object.keys(CATALOG).filter(name => CATALOG[name].ollama);
    for (const [platform, installerUrl] of Object.entries(OLLAMA_DOWNLOADS)) {
      // Quote each model independently so shared layers cannot hide a missing pin.
      for (const name of names) {
        const items = await quoteSetup([name], { catalog: CATALOG, platform, installerUrl, hasBlob: () => false });
        expect(items).toHaveLength(2);
        for (const item of items) expect(item.bytes).toBeGreaterThan(0);
      }
    }
  });

  it("keeps the copyright in its published spelling", () => {
    expect(createRequire(import.meta.url)("./package.json").build.copyright).toBe("Copyright © 2026 VoidExploit");
  });

  it("reports a full disk from either form of Ollama failure", async () => {
    for (const status of [200, 502]) {
      await expect(pullModel(Response.json({ error: "write: no space left on device" }, { status }), vi.fn()))
        .rejects.toMatchObject({ key: "setup.diskFull" });
    }
  });

  it("quotes the bytes the queue needs, counting shared and already present layers once", async () => {
    const items = await quoteSetup(["nemotron-streaming", "helper", "writer", "s1-mini"], hardware);
    const bytes = 320000000 + sizes.speechBytes + 120000256 + 900000000 + sizes.cleanupBytes;
    expect(totalBytes(items)).toBe(bytes);
    const offer = { bytes, downloadGb: 0, cleanup: { bytes: sizes.cleanupBytes, gb: 0.46 } };
    expect(offerGb(offer, true)).toBe(Math.round(bytes / 1e8) / 10);
    expect(offerGb(offer, false)).toBe(Math.round((bytes - sizes.cleanupBytes) / 1e8) / 10);
  });

  it("quotes a packaged tier before consent without fetching any metadata", async () => {
    const items = await quoteSetup(["gemma4:e2b"], {
      catalog: { "gemma4:e2b": { ollama: true } }, platform: "win32", installerUrl: "installer",
      hasBlob: () => false,
    });
    expect(items.map((item: {name: string}) => item.name)).toEqual(["ollama-installer", "gemma4:e2b"]);
    expect(totalBytes(items)).toBeGreaterThan(5e9);
  });

  it("withholds an ETA after a tiny second chunk", async () => {
    const progress = vi.fn();
    let time = 0;
    await runQueue({ items: [{ name: "test", bytes: 7e9 }], next: 0 },
      async (_item: unknown, report: (bytes: number) => void) => {
        report(8192);
        time += 1500;
        report(16384);
      }, vi.fn(), progress, () => time);
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({ loaded: 16384, seconds: null }));
  });

  it("one acceptance starts sequential transfers, checkpointing only completed items", async () => {
    const items = await quoteSetup(["nemotron-streaming", "helper", "s1-mini"], hardware);
    const queue = { items, next: 0 };
    const started: string[] = [], progress = vi.fn(), saved = vi.fn();
    let fail = true, active = 0, clock = 0;
    const transfer = async (item: { name: string; bytes: number }, report: (received: number) => void) => {
      expect(++active).toBe(1);
      started.push(item.name);
      await Promise.resolve();
      report(1000);
      clock += 6000;
      report(8000);
      active--;
      if (item.name === "helper" && fail) throw Error("interrupted");
    };
    await expect(runQueue(queue, transfer, saved, progress, () => clock)).rejects.toThrow("interrupted");
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({ loaded: 1000, seconds: null }));
    expect(queue.next).toBe(2);
    expect(saved).toHaveBeenCalledTimes(2);
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({ loaded: 320000000 + sizes.speechBytes + 8000, seconds: expect.any(Number) }));
    fail = false;
    await runQueue(structuredClone(queue), transfer, saved, progress);
    expect(started).toEqual(["ollama-installer", "nemotron-streaming", "helper", "helper", "s1-mini"]);
    expect(progress).toHaveBeenLastCalledWith(null);
  });

  it("waits for a concurrent Settings pull and then finishes the queued pull", async () => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({ error: "model_busy" }, { status: 409 })).mockResolvedValueOnce(new Response("ok"));
    const wait = vi.fn();
    const response = await createRequire(import.meta.url)("./setup-downloads.js").waitForPull(request, wait);
    expect(await response.text()).toBe("ok");
    expect(wait).toHaveBeenCalledOnce();
  });

  it("reports an unrelated conflict without waiting for a Settings pull", async () => {
    const request = vi.fn(() => Response.json({ error: "conflict" }, { status: 409 }));
    const wait = vi.fn();
    const response = await createRequire(import.meta.url)("./setup-downloads.js").waitForPull(request, wait);
    expect(wait).not.toHaveBeenCalled();
    await expect(pullModel(response, vi.fn())).rejects.toMatchObject({ key: "setup.pullConflict" });
  });

  it("uses received layer counts and requires the final success record", async () => {
    const update = vi.fn();
    const data = '{"digest":"a","completed":23}\n{"digest":"b","completed":7}\n';
    await expect(pullModel(new Response(data), update)).rejects.toThrow("interrupted");
    expect(update).toHaveBeenLastCalledWith(30);
    await pullModel(new Response(data + '{"status":"success"}'), update);
  });
});
