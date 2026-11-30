import { expect, it, vi } from "vitest";
import { askPlan } from "@/lib/buddy/phoneAsk";
import { panelInkStatus, panelMarkWindow } from "./ink";

it("keeps a stroke for the presenter across a phone question and a resumed answer", async () => {
  const strokeTime = 10;
  let previous = 0;
  let now = 20;
  const begin = vi.fn(async () => {
    const window = { previous, started: now };
    previous = now++;
    return window;
  });
  const last = { current: undefined };
  const ask = (source: "phone" | "presenter", continuing = false) =>
    panelMarkWindow(askPlan(source).capture, continuing, last, begin);
  const phone = await ask("phone");
  const presenter = await ask("presenter");
  expect(presenter!.previous).toBeLessThan(strokeTime);
  expect(presenter!.started).toBeGreaterThan(strokeTime);
  expect(phone).toBeUndefined();
  expect(await ask("presenter", true)).toEqual(presenter);
  expect(begin).toHaveBeenCalledTimes(1);
  expect((await ask("presenter"))!.previous).toBe(presenter!.started);
});

it("selects the panel indicator from the captured fresh marks", () => {
  expect(panelInkStatus({ userInk: true })).toBe("usingMark");
  expect(panelInkStatus({})).toBeNull();
  expect(panelInkStatus({ inkOffScreen: true })).toBe("markOffScreen");
});
