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
    deliver("init", { display:{id:2,bounds:{x:-800,y:-80,width:800,height:640}}, labels:{exitHint:"Use Close", rect:"Rectangle"}, keep:false });
    deliver("active", true);
    expect(document.querySelector("aside")?.getAttribute("role")).toBe("status");
    expect(document.querySelector("#exit-hint")?.textContent).toBe("Use Close");
    const nav = document.querySelector("nav")!;
    expect(nav.querySelectorAll("*:not(button):not(div[role=group])")).toHaveLength(0);
    expect(nav.querySelector("[aria-haspopup], [popovertarget], [contenteditable]")).toBeNull();
    const buttons = Array.from(nav.querySelectorAll("button"));
    expect(buttons).toHaveLength(19);
    expect(buttons.every(button => typeof button.onpointerdown === "function")).toBe(true);
    expect([base.width, base.height, canvas.width, canvas.height]).toEqual([1000,800,1000,800]);
    expect(saved.setTransform).toHaveBeenCalledWith(1.25,0,0,1.25,1000,100);
    pointer("pointerdown", 10, 20);
    pointer("pointerup", 60, 120);
    render(0);
    expect(canvas.setPointerCapture).toHaveBeenCalledWith(7);
    expect(saved.moveTo).toHaveBeenCalledWith(-790,-60);
    expect(saved.lineTo).toHaveBeenCalledWith(-740,40);
    const rectangle = buttons.find(button => button.textContent === "Rectangle")!;
    rectangle.onpointerdown!.call(rectangle, Object.assign(new MouseEvent("pointerdown"), { isPrimary: true }) as PointerEvent);
    expect(rectangle.getAttribute("aria-pressed")).toBe("true");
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

// Pill widths and full-width toolbar heights measured in Electron with the shipped labels.
it.each([
  { lang: "en", pillWidth: 400, barHeight: 122 },
  { lang: "it", pillWidth: 466, barHeight: 122 },
  { lang: "ru", pillWidth: 515, barHeight: 141 },
  { lang: "ro", pillWidth: 418, barHeight: 141 },
  { lang: "ja", pillWidth: 427, barHeight: 146 },
])("keeps the $lang toolbar clear until the presenter moves it", async ({ lang, pillWidth, barHeight }) => {
  vi.resetModules();
  document.body.innerHTML = new DOMParser().parseFromString(
    readFileSync("apps/desktop/ink/index.html", "utf8"), "text/html",
  ).body.innerHTML;
  const css = document.createElement("style");
  css.textContent = readFileSync("apps/desktop/ink/style.css", "utf8");
  document.head.append(css);
  const bar = document.querySelector("section")!;
  const coord = (axis: "top" | "left") => parseFloat(getComputedStyle(bar)[axis]);
  // The ink CSS caps width at 560. The packaged English pill measured x445..842,
  // with the overlay stylesheet placing its 32px box at y10.
  Object.defineProperties(bar, {
    offsetWidth: { get: () => parseFloat(bar.style.width) || 560 },
    offsetHeight: { get: () => barHeight },
    offsetLeft: { get: () => coord("left") }, offsetTop: { get: () => coord("top") },
  });
  vi.spyOn(bar, "getBoundingClientRect").mockImplementation(() => new DOMRect(coord("left"), coord("top"), bar.offsetWidth, bar.offsetHeight));
  vi.stubGlobal("innerWidth", 1280);
  vi.stubGlobal("innerHeight", 720);
  let deliver!: (key: string, value: unknown) => void;
  vi.stubGlobal("ink", { listen: (fn: typeof deliver) => { deliver = fn; }, control: vi.fn() });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ({ setTransform() {} }) as CanvasRenderingContext2D);
  try {
    await import("./ink/view.mjs");
    deliver("init", { display: { id: 2, bounds: { x: -1280, y: -80, width: 1280, height: 720 } }, labels: {}, keep: false });
    deliver("active", true);
    expect([coord("left"), coord("top")]).toEqual([12, 12]);
    deliver("obstacles", [{ left: 445, top: 10, right: 842, bottom: 42 }]);
    expect(coord("top")).toBeGreaterThanOrEqual(42);
    // 1280x720 at 150%. The separate panel is 380x520 DIP and can span
    // the full viewport height. Send its intersection on the negative-origin display.
    vi.stubGlobal("innerWidth", 853);
    vi.stubGlobal("innerHeight", 480);
    const { localRect } = await import("./okfilow-move.js");
    const display = { x: -853, y: -80, width: 853, height: 480 };
    const panel = localRect({ x: display.x + 8, y: display.y + 8, width: 380, height: 520 }, display);
    const left = (853 - pillWidth) / 2;
    deliver("obstacles", [panel, { left, top: 10, right: left + pillWidth, bottom: 42 }]);
    expect(coord("left")).toBeGreaterThanOrEqual(panel.right);
    expect(coord("top")).toBeGreaterThanOrEqual(42);
    expect(coord("left") + bar.offsetWidth).toBeLessThanOrEqual(853);
    expect(coord("top") + bar.offsetHeight).toBeLessThanOrEqual(480);

    const autoY = coord("top");
    if (lang === "en") {
      const handle = bar.querySelector<HTMLButtonElement>(".move")!;
      handle.setPointerCapture = vi.fn();
      const pointer = (y: number) => Object.assign(new MouseEvent("pointermove", {
        clientX: coord("left") + 2, clientY: y,
      }), { isPrimary: true, pointerId: 7 }) as PointerEvent;
      handle.onpointerdown!.call(handle, pointer(autoY + 2));
      handle.onpointermove!.call(handle, pointer(autoY + 18));
    } else deliver("command", "↓");
    const manualX = coord("left");
    deliver("obstacles", []);
    expect([coord("left"), coord("top")]).toEqual([manualX, autoY + 16]);
  } finally { css.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); }
});
