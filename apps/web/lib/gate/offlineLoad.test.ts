import { afterEach, expect, it, vi } from "vitest";

class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((ev: { data: unknown }) => void) | null = null; onerror: unknown = null;
  posted: unknown[] = []; ended = false;
  constructor() { FakeWorker.all.push(this); }
  postMessage(m: unknown) { this.posted.push(m); }
  terminate() { this.ended = true; }
}
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

it("Offline ends a pre-filter download; a model in the browser cache still loads", async () => {
  const listeners = new Set<(v: boolean) => void>();
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("localStorage", { getItem: () => "yes", setItem() {}, removeItem() {} });
  vi.stubGlobal("window", { confirm: () => true });
  vi.stubGlobal("filow", { onOffline: (fn: (v: boolean) => void) => { listeners.add(fn); return () => listeners.delete(fn); } });
  const { loadGate } = await import("./client");
  const ready = loadGate();
  for (const fn of [...listeners]) fn(true);
  expect(FakeWorker.all.map((w) => w.ended)).toEqual([true, false]);
  expect(FakeWorker.all[1].posted).toEqual(FakeWorker.all[0].posted);
  FakeWorker.all[1].onmessage!({ data: { type: "ready" } });
  await ready;
  expect(listeners.size).toBe(0);
});
