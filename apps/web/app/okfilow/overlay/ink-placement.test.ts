// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import Overlay from "./page";

it("keeps the drawing toolbar's obstacle report steady while the visible bubble follows the cursor", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let moveCursor!: (point: { x: number; y: number }) => void;
  const send = vi.fn();
  const bridge = {
    inkObstacles: send,
    overlayReady() {},
    status: async () => ({}),
    onState(fn: (s: { mode: string }) => void) { fn({ mode: "thinking" }); return () => {}; },
    onCursor(fn: typeof moveCursor) { moveCursor = fn; fn({ x: 640, y: 360 }); return () => {}; },
  };
  vi.stubGlobal("okFilow", new Proxy(bridge, {
    get(target, key: keyof typeof bridge) {
      return target[key] ?? (key.startsWith("on") ? () => () => {} : undefined);
    },
  }));
  const root = createRoot(document.body.appendChild(document.createElement("main")));
  const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  try {
    await act(async () => root.render(createElement(Overlay)));
    await advance(32);
    const pill = document.querySelector<HTMLElement>(".okf-notch")!;
    Object.defineProperties(pill, {
      offsetWidth: { value: 400 }, offsetHeight: { value: 32 },
      offsetLeft: { value: 640 }, offsetTop: { value: 10 },
    });
    await advance(100);
    expect(send).toHaveBeenLastCalledWith([{ left: 440, top: 10, right: 840, bottom: 42 }]);
    send.mockClear();
    const bubble = document.querySelector<HTMLElement>(".okf-bubble:not(.okf-hidden)")!;
    const start = bubble.style.transform;
    moveCursor({ x: 100, y: 80 });
    await advance(500);
    expect(bubble.style.transform).not.toBe(start);
    expect(send).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
