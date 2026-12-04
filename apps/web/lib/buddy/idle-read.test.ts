import { expect, it, vi } from "vitest";
import { createIdleRead } from "./idle-read";

const gate = () => { let open!: () => void; const wait = new Promise<void>(r => { open = r; }); return { wait, open }; };
it("waits for everything the answer still asks, whether or not it works", async () => {
  const grounding = gate();
  const send = vi.fn(async () => {});
  const started = createIdleRead().start([grounding.wait, Promise.reject(new Error("no facts"))], () => true, send);
  await new Promise(r => setTimeout(r));
  expect(send).not.toHaveBeenCalled();
  grounding.open();
  await started;
  expect(send).toHaveBeenCalledOnce();
});
it.each(["cancel", "newer", "not allowed"])("sends nothing on %s", async how => {
  const grounding = gate();
  const send = vi.fn(async () => {});
  const idle = createIdleRead();
  const started = idle.start([grounding.wait], () => how !== "not allowed", send);
  if (how === "cancel") idle.cancel();
  if (how === "newer") void idle.start([], () => false, send);
  grounding.open();
  await started;
  expect(send).not.toHaveBeenCalled();
});
it("cancels a read in progress, and a failed one is silent", async () => {
  const idle = createIdleRead();
  let signal!: AbortSignal;
  const started = idle.start([], () => true, s => { signal = s; return new Promise((_, reject) => s.addEventListener("abort", () => reject(s.reason))); });
  await vi.waitFor(() => expect(signal).toBeDefined());
  idle.cancel();
  await expect(started).resolves.toBeUndefined();
});
