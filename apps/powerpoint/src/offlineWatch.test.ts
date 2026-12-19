import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { watchOffline } from "./offlineWatch";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it("stops once when Offline goes on, and asks no more", async () => {
  let offline = false; const read = vi.fn(async () => offline), stop = vi.fn();
  watchOffline(read, stop);
  await vi.advanceTimersByTimeAsync(2500);
  expect(stop).not.toHaveBeenCalled();
  offline = true;
  await vi.advanceTimersByTimeAsync(1000);
  expect(stop).toHaveBeenCalledOnce();
  const asked = read.mock.calls.length;
  await vi.advanceTimersByTimeAsync(5000);
  expect(read).toHaveBeenCalledTimes(asked);
  expect(stop).toHaveBeenCalledOnce();
});
it("asks at once, so Offline switched on while the take was opening ends it", async () => {
  const stop = vi.fn(); watchOffline(async () => true, stop);
  await vi.advanceTimersByTimeAsync(0);
  expect(stop).toHaveBeenCalledOnce();
});
it("a failed question does not end the take, and the next one still counts", async () => {
  const read = vi.fn<() => Promise<boolean>>().mockRejectedValueOnce(new Error("busy")).mockResolvedValue(true), stop = vi.fn();
  watchOffline(read, stop);
  await vi.advanceTimersByTimeAsync(0);
  expect(stop).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1000);
  expect(stop).toHaveBeenCalledOnce();
});
it("a take that ended is not stopped by an answer that comes later", async () => {
  let answer!: (v: boolean) => void; const stop = vi.fn();
  const end = watchOffline(() => new Promise(r => { answer = r; }), stop);
  end(); answer(true);
  await vi.advanceTimersByTimeAsync(3000);
  expect(stop).not.toHaveBeenCalled();
});
