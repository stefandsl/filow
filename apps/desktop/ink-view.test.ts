// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

it("captures pen and shape previews independently of committed ink", async () => {
  document.body.innerHTML = new DOMParser().parseFromString(
    readFileSync("apps/desktop/ink/index.html", "utf8"), "text/html",
  ).body.innerHTML;
  const context = () => ({
    stroke: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), clearRect: vi.fn(),
    setTransform: vi.fn(), beginPath() {}, arc() {}, fill() {},
  });
  const canvas = document.querySelector<HTMLCanvasElement>("#preview")!;
  const base = document.querySelector<HTMLCanvasElement>("#ink")!;
  const preview = context(), saved = context();
  Object.assign(canvas, { getContext: () => preview, setPointerCapture: vi.fn() });
  Object.assign(base, { getContext: () => saved });
  let render!: FrameRequestCallback;
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => { render = fn; return 1; });
  vi.stubGlobal("devicePixelRatio", 1.25);
  let deliver!: (key: string, value: unknown) => void;
  vi.stubGlobal("ink", { listen: (fn: typeof deliver) => { deliver = fn; }, control: vi.fn() });
  const pointer = (kind: "pointerdown" | "pointerup" | "pointermove" | "lostpointercapture", x: number, y: number) => {
    const event = Object.assign(new MouseEvent(kind, { clientX:x, clientY:y }), { pointerId:7 });
    canvas[`on${kind}`]?.call(canvas, event as PointerEvent);
  };
  try {
    await import("./ink/view.mjs");
    deliver("init", { display:{id:2,bounds:{x:-800,y:-80,width:800,height:640}}, labels:{exitHint:"Use Close"}, keep:false });
    deliver("active", true);
    expect(document.querySelector("aside")?.getAttribute("role")).toBe("status");
    expect(document.querySelector("section")?.title).toBe("Use Close");
    expect([base.width, base.height, canvas.width, canvas.height]).toEqual([1000,800,1000,800]);
    expect(saved.setTransform).toHaveBeenCalledWith(1.25,0,0,1.25,1000,100);
    pointer("pointerdown", 10, 20);
    pointer("pointerup", 60, 120);
    render(0);
    expect(canvas.setPointerCapture).toHaveBeenCalledWith(7);
    expect(saved.moveTo).toHaveBeenCalledWith(-790,-60);
    expect(saved.lineTo).toHaveBeenCalledWith(-740,40);
    deliver("command","rect");
    pointer("pointerdown", 40, 30);
    pointer("pointermove", 90, 60);
    render(10);
    expect(preview.lineTo).toHaveBeenCalledWith(-760,-20);
    pointer("lostpointercapture", 90, 60);
    render(20);
    expect(preview.clearRect).toHaveBeenCalled();
    expect(saved.stroke).toHaveBeenCalledTimes(1);
    deliver("command","laser");
    pointer("pointermove",90,60);
    render(performance.now());
    render(performance.now()+1600);
    expect(saved.stroke).toHaveBeenCalledTimes(1);
    expect(saved.clearRect).not.toHaveBeenCalled();
    deliver("command","undo");
    render(2000);
    expect(saved.clearRect).toHaveBeenCalledOnce();
    expect(saved.stroke).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); }
});
