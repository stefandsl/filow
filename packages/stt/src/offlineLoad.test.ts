import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { preloadWhisper } from "./whisperModels";
import { LocalWhisperStt } from "./whisper";

// Offline switched on while a page loads a model: the worker ends with its transfers, and a new one loads.
// From the browser cache that works; a download is refused, since new requests are blocked by then.
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  posted: unknown[] = []; ended = false;
  constructor() { FakeWorker.all.push(this); }
  postMessage(m: unknown) { this.posted.push(m); }
  terminate() { this.ended = true; }
}
let listeners: Set<(v: boolean) => void>;
const offline = (v: boolean) => { for (const fn of [...listeners]) fn(v); };
const started = { onTranscript: () => {}, onError: () => {} };
beforeEach(() => {
  FakeWorker.all = []; listeners = new Set();
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("filow", { onOffline: (fn: (v: boolean) => void) => { listeners.add(fn); return () => listeners.delete(fn); } });
});
afterEach(() => { vi.unstubAllGlobals(); });

it("a download in Settings ends and is tried again from the cache", async () => {
  const done = preloadWhisper("m", () => {});
  offline(false);
  expect(FakeWorker.all).toHaveLength(1);
  offline(true);
  expect(FakeWorker.all.map((w) => w.ended)).toEqual([true, false]);
  expect(FakeWorker.all[1].posted).toEqual([{ type: "load", model: "m" }]);
  FakeWorker.all[1].onmessage!({ data: { type: "error", message: "refused" } });
  await expect(done).rejects.toThrow("refused");
  expect(listeners.size, "no listener is left").toBe(0);
});
it("a model that is loaded is left alone", async () => {
  const done = preloadWhisper("m", () => {});
  FakeWorker.all[0].onmessage!({ data: { type: "ready", device: "wasm" } });
  expect(await done).toBe("wasm");
  expect(listeners.size).toBe(0);
});
it("the user's Stop leaves no listener that starts the download again", async () => {
  const ctl = new AbortController(); const done = preloadWhisper("m", () => {}, ctl.signal);
  ctl.abort();
  await expect(done).rejects.toMatchObject({ name: "AbortError" });
  offline(true);
  expect(FakeWorker.all).toHaveLength(1);
});
it("a take that is loading its model does the same, and a stopped take starts nothing", async () => {
  const stt = new LocalWhisperStt("m"); const start = stt.start(started);
  offline(true);
  expect(FakeWorker.all.map((w) => w.ended)).toEqual([true, false]);
  FakeWorker.all[1].onmessage!({ data: { type: "error", message: "refused" } });
  await expect(start).rejects.toThrow("refused");
  const second = new LocalWhisperStt("m"); void second.start(started);
  second.stop(); offline(true);
  expect(FakeWorker.all).toHaveLength(3);
});
