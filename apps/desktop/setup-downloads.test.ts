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
  it("quotes the bytes the queue needs, counting shared and already present layers once", async () => {
    const items = await quoteSetup(["nemotron-streaming", "helper", "writer", "s1-mini"], hardware);
    const bytes = 320000000 + sizes.speechBytes + 120000256 + 900000000 + sizes.cleanupBytes;
    expect(totalBytes(items)).toBe(bytes);
    const offer = { bytes, downloadGb: 0, cleanup: { bytes: sizes.cleanupBytes, gb: 0.46 } };
    expect(offerGb(offer, true)).toBe(Math.round(bytes / 1e8) / 10);
    expect(offerGb(offer, false)).toBe(Math.round((bytes - sizes.cleanupBytes) / 1e8) / 10);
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
      clock += 2000;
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

  it("uses received layer counts and requires the final success record", async () => {
    const update = vi.fn();
    const data = '{"digest":"a","completed":23}\n{"digest":"b","completed":7}\n';
    await expect(pullModel(new Response(data), update)).rejects.toThrow("interrupted");
    expect(update).toHaveBeenLastCalledWith(30);
    await pullModel(new Response(data + '{"status":"success"}'), update);
  });
});
