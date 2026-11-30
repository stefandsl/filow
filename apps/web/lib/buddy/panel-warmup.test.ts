import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { createPanelWarmup, idleForWarmup, warmQuestionVoice } from "./panel-warmup";

it.each(["natural", "system", "cloud", "off", "disabled", "missing", "interrupted"])("preloads the installed question model before the %s voice", async scenario => {
  const calls: string[] = [];
  const controller = new AbortController();
  const bridge = {
    status: async () => ({ ...idle, enabled: scenario !== "disabled", voice: ["disabled", "missing", "interrupted"].includes(scenario) ? "natural" : scenario }),
    stt: { warm: async () => {
      calls.push("stt");
      if (scenario === "interrupted") controller.abort();
      return scenario !== "missing";
    } },
    tts: { warm: async () => { calls.push("natural"); return true; } },
  } as unknown as Parameters<typeof warmQuestionVoice>[0];
  await warmQuestionVoice(bridge, controller.signal, () => { calls.push("system"); });
  expect(calls).toEqual(scenario === "disabled" ? [] : ["natural", "system"].includes(scenario) ? ["stt", scenario] : ["stt"]);
});

afterEach(() => { vi.useRealTimers(); });
const idle = { enabled: true, mode: "idle", provider: "local", offline: false } as const;
it("checks the current panel status when the timer fires", () => {
  expect(idleForWarmup(idle)).toBe(true);
  expect(idleForWarmup({ ...idle, enabled: false })).toBe(false);
  expect(idleForWarmup({ ...idle, takeRunning: true })).toBe(false);
  expect(idleForWarmup({ ...idle, mode: "listening" })).toBe(false);
  expect(idleForWarmup({ ...idle, provider: "cloud" })).toBe(false);
  expect(idleForWarmup({ ...idle, provider: "cloud", offline: true })).toBe(true);
});

it("waits five seconds, starts once, and cancels the pending request on key-down", async () => {
  vi.useFakeTimers();
  const warm = createPanelWarmup();
  const aborted = vi.fn();
  const send = vi.fn(async (signal: AbortSignal, claim: () => boolean) => {
    expect(claim()).toBe(true);
    await new Promise<void>(resolve => signal.addEventListener("abort", () => { aborted(); resolve(); }));
  });
  const cleanup = warm.schedule(send);
  await vi.advanceTimersByTimeAsync(4999);
  expect(send).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(send).toHaveBeenCalledTimes(1);
  expect(warm.schedule(send)).toBeUndefined();
  warm.interrupt();
  expect(send.mock.calls[0][0].aborted).toBe(true);
  warm.interrupt();
  cleanup?.();
  warm.schedule(send);
  await vi.advanceTimersByTimeAsync(5000);
  expect(send).toHaveBeenCalledTimes(1);
  expect(aborted).toHaveBeenCalledTimes(1);
});

it("subscribes the panel warm-up interrupt to shortcut-down through the preload", () => {
  const panel = readFileSync(new URL("../../app/okfilow/panel/page.tsx", import.meta.url), "utf8");
  const preload = readFileSync(new URL("../../../desktop/okfilow-preload.js", import.meta.url), "utf8");
  expect(preload).toContain('onShortcutDown: on("okfilow:shortcut-down")');
  expect(panel).toContain("b.onShortcutDown?.(() => warmup.current.interrupt())");
});

it("declines a late status reply and a new schedule after a shortcut during setup", async () => {
  vi.useFakeTimers();
  const warm = createPanelWarmup();
  let tryStart!: () => boolean;
  warm.schedule(async (_, claim) => { tryStart = claim; });
  await vi.advanceTimersByTimeAsync(5000);
  warm.interrupt();
  expect(tryStart()).toBe(false);
  expect(warm.schedule(vi.fn())).toBeUndefined();
});
