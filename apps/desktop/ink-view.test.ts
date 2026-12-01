// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { inkPlacement } from "./okfilow-rects.js";
import { panelPosition } from "./okfilow-move.js";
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
    const event = Object.assign(new MouseEvent(kind, { clientX:x, clientY:y }), { pointerId:7, isPrimary:true, pointerType:"mouse" });
    canvas[`on${kind}`]?.call(canvas, event as PointerEvent);
  };
  try {
    await import("./ink/view.mjs");
    deliver("init", { display:{id:2,bounds:{x:-800,y:-80,width:800,height:640}}, labels:{exitHint:"Use Close", rect:"Rectangle", save:"Save picture"}, keep:false });
    deliver("active", true);
    expect(document.querySelector("aside")?.getAttribute("role")).toBe("status");
    expect(document.querySelector("#exit-hint")?.textContent).toBe("Use Close");
    const nav = document.querySelector("nav")!;
    expect(nav.querySelectorAll("*:not(button):not(div[role=group])")).toHaveLength(0);
    expect(nav.querySelector("[aria-haspopup], [popovertarget], [contenteditable]")).toBeNull();
    const buttons = Array.from(nav.querySelectorAll("button"));
    const drawImage = vi.fn();
    const ctx = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    const png = vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("visible ink");
    const visible = (window as unknown as {snapshotInk(visible:boolean):string}).snapshotInk(true);
    expect(visible).toBe("visible ink");
    expect(drawImage.mock.calls).toEqual([[base,0,0],[canvas,0,0]]);
    ctx.mockRestore();
    png.mockRestore();
    const input = (type: string, id: number, primary = true, button = 0, clientX = 20) => Object.assign(new MouseEvent("pointer", { button, clientX, clientY:30 }), {
      pointerType:type, pointerId:id, isPrimary:primary, pressure:0.8,
    }) as PointerEvent;
    const shots = () => (window as unknown as {snapshotInk(): {width:number}[]}).snapshotInk();
    const saveButton = buttons.find(button => button.textContent === "Save picture")!;
    saveButton.setPointerCapture = vi.fn();
    const control = vi.mocked((window as unknown as { ink:{ control:ReturnType<typeof vi.fn> } }).ink.control);
    for (const [width, height] of [[50,48], [30,30], [1,1], [0,0]]) {
      const touch = Object.assign(input("touch", 3), { width, height });
      canvas.onpointerdown!(touch);
      canvas.onpointerup!(touch);
      expect(shots()).toHaveLength(1);
      deliver("command", "undo");
      control.mockClear();
      saveButton.onpointerdown!(touch);
      expect(control).toHaveBeenCalledWith("save");
      saveButton.dispatchEvent(Object.assign(new Event("lostpointercapture", { bubbles:true }), { pointerId:3 }));
    }
    for (const type of ["pen", "touch"]) {
      canvas.onpointerdown!(input(type, 2, false));
      canvas.onpointerdown!(input(type, 1));
      canvas.onpointermove!(input(type, 2, false));
      canvas.onpointercancel!(input(type, 2, false));
      canvas.onpointerup!(input(type, 1));
      expect(shots().map(s => s.width)).toEqual([3]);
      canvas.onpointerdown!(input(type, 1));
      canvas.onpointermove!(input(type, 1, true, 0, 60));
      canvas.onpointercancel!(input(type, 1));
      canvas.onpointerup!(input(type, 1));
      expect(shots()).toHaveLength(2);
      expect(shots().at(-1)).toMatchObject({points:[{x:-780,y:-50},{x:-740,y:-50}]});
      deliver("command", "undo");
      canvas.onpointerdown!(input("pen", 1, true, 5));
      canvas.onpointerup!(input("pen", 1, true, 5));
      expect(shots()).toHaveLength(0);
    }
    saved.stroke.mockClear();
    render(0);
    saved.clearRect.mockClear();
    expect(buttons).toHaveLength(20);
    expect(buttons.every(button => typeof button.onpointerdown === "function")).toBe(true);
    expect([base.width, base.height, canvas.width, canvas.height]).toEqual([1000,800,1000,800]);
    expect(saved.setTransform).toHaveBeenCalledWith(1.25,0,0,1.25,1000,100);
    pointer("pointerdown", 10, 20);
    pointer("pointerup", 60, 120);
    render(0);
    expect(canvas.setPointerCapture).toHaveBeenCalledWith(7);
    expect(saved.moveTo).toHaveBeenCalledWith(-790,-60);
    expect(saved.lineTo).toHaveBeenCalledWith(-740,40);
    const save = buttons.find(button => button.textContent === "Save picture")!;
    save.setPointerCapture = vi.fn();
    for (const type of ["pen", "touch"]) {
      save.onpointerdown!(input(type, 1));
      expect((window as unknown as { ink:{ control:unknown } }).ink.control).toHaveBeenLastCalledWith("save");
      save.dispatchEvent(Object.assign(new Event("lostpointercapture", { bubbles:true }), { pointerId:1 }));
    }
    const rectangle = buttons.find(button => button.textContent === "Rectangle")!;
    rectangle.setPointerCapture = vi.fn();
    rectangle.onpointerdown!.call(rectangle, Object.assign(new MouseEvent("pointerdown"), { isPrimary: true }) as PointerEvent);
    rectangle.dispatchEvent(new Event("lostpointercapture", { bubbles:true }));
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

// Electron measurements with shipped labels: full width at 100%, 441 DIP at 150% (heights rounded up).
it.each([
  { lang: "en", pillWidth: 400, barHeight: 122, wrappedHeight: 137 },
  { lang: "it", pillWidth: 466, barHeight: 122, wrappedHeight: 194 },
  { lang: "ru", pillWidth: 515, barHeight: 141, wrappedHeight: 223 },
  { lang: "ro", pillWidth: 418, barHeight: 141, wrappedHeight: 223 },
  { lang: "ja", pillWidth: 427, barHeight: 146, wrappedHeight: 173 },
])("keeps the $lang toolbar clear until the presenter moves it", async ({ lang, pillWidth, barHeight, wrappedHeight }) => {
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
    offsetHeight: { get: () => bar.offsetWidth <= 441 ? wrappedHeight : barHeight },
    offsetLeft: { get: () => coord("left") }, offsetTop: { get: () => coord("top") },
  });
  vi.spyOn(bar, "getBoundingClientRect").mockImplementation(() => new DOMRect(coord("left"), coord("top"), bar.offsetWidth, bar.offsetHeight));
  vi.stubGlobal("innerWidth", 1280);
  vi.stubGlobal("innerHeight", 720);
  let deliver!: (key: string, value: unknown) => void;
  vi.stubGlobal("ink", { listen: (fn: typeof deliver) => { deliver = fn; }, control: vi.fn() });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ({ setTransform() {}, clearRect() {} }) as CanvasRenderingContext2D);
  try {
    await import("./ink/view.mjs");
    deliver("init", { display: { id: 2, bounds: { x: -1280, y: -80, width: 1280, height: 720 } }, labels: { undo: "Undo" }, keep: false });
    deliver("active", true);
    expect([coord("left"), coord("top")]).toEqual([12, 12]);
    bar.dispatchEvent(new Event("pointerenter"));
    deliver("obstacles", [{ left: 445, top: 10, right: 842, bottom: 42 }]);
    expect(coord("top")).toBe(12);
    const undo = Array.from(bar.querySelectorAll("button")).find(b => b.textContent === "Undo")!;
    undo.setPointerCapture = vi.fn();
    const down = Object.assign(new MouseEvent("pointerdown"), { isPrimary: true, pointerId: 7 });
    undo.onpointerdown!.call(undo, down as PointerEvent);
    bar.dispatchEvent(new Event("pointerleave"));
    expect(coord("top")).toBe(12);
    bar.dispatchEvent(Object.assign(new Event("lostpointercapture"), { pointerId: 7 }));
    expect(coord("top")).toBeGreaterThanOrEqual(42);
    // 1280x720 at 150%. The separate panel is 380x520 DIP and can span
    // the full viewport height. Send its intersection on the negative-origin display.
    vi.stubGlobal("innerWidth", 853);
    vi.stubGlobal("innerHeight", 480);
    const display = { x: -853, y: -80, width: 853, height: 480 };
    const [x, y] = panelPosition({ ...display, height: 448 }, null, 380, 520);
    const overlay = { isVisible: () => true, isDestroyed: () => false, webContents: {} };
    const placement = inkPlacement(new Map([[2, overlay]]), () => ({
      isVisible: () => true, isDestroyed: () => false, getBounds: () => ({ x, y, width: 380, height: 520 }),
    }));
    const left = (853 - pillWidth) / 2;
    placement.receive(overlay.webContents, [{ left, top: 10, right: left + pillWidth, bottom: 42 }]);
    const obstacles = placement.forDisplay({ id: 2, bounds: display });
    const panel = obstacles[1];
    expect(placement.forDisplay({ id: 1, bounds: { ...display, x: 0 } })).toEqual([]);
    deliver("obstacles", obstacles);
    expect(panel).toEqual({ left: 465, top: 0, right: 845, bottom: 440 });
    expect(coord("left") + bar.offsetWidth).toBeLessThanOrEqual(panel.left);
    expect(bar.offsetWidth).toBe(441);
    expect(bar.offsetHeight).toBe(wrappedHeight);
    expect(coord("top")).toBeGreaterThanOrEqual(42);
    expect(coord("left") + bar.offsetWidth).toBeLessThanOrEqual(853);
    expect(coord("top") + bar.offsetHeight).toBeLessThanOrEqual(480);

    const autoY = coord("top");
    if (["en","it","ja"].includes(lang)) {
      const handle = bar.querySelector<HTMLButtonElement>(".move")!;
      handle.setPointerCapture = vi.fn();
      const pointer = (y: number) => Object.assign(new MouseEvent("pointermove", {
        clientX: coord("left") + 2, clientY: y,
      }), { isPrimary: true, pointerId: 7, pointerType: lang === "en" ? "mouse" : lang === "it" ? "pen" : "touch" }) as PointerEvent;
      handle.onpointerdown!.call(handle, pointer(autoY + 2));
      handle.onpointermove!.call(handle, pointer(autoY + 18));
    } else deliver("command", "↓");
    const manualX = coord("left");
    deliver("obstacles", []);
    expect([coord("left"), coord("top")]).toEqual([manualX, autoY + 16]);
  } finally { css.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); }
});
