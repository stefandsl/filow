import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { inkModel, screenPoint, viewport, laserAlpha } from "./ink/model.mjs";
import { inkPillReporter } from "../web/components/okfilow/hit-rects";
import { inkPlacement } from "./okfilow-rects.js";
import { markAnchor, picturePlan } from "./ink/picture.mjs";
import { DICTIONARIES } from "../../packages/core/src/i18n";
const { createInk, labels } = createRequire(import.meta.url)("./ink/controller");
const display = { id: 8, scaleFactor: 1, bounds: { x: -1600, y: -300, width: 1600, height: 900 } };

describe("screen ink", () => {
  it.each([1,1.25,1.5,2])("maps local DIP samples to the same physical pixel at scale %s", scale => {
    const p = screenPoint(display, 40, 100);
    const v = viewport(display, scale);
    expect(p).toEqual({ x: -1560, y: -200 });
    expect([v.width,v.height]).toEqual([1600*scale,900*scale]);
    expect(v.transform).toEqual([scale,0,0,scale,1600*scale,300*scale]);
    expect([p.x*scale + v.transform[4], p.y*scale + v.transform[5]]).toEqual([40*scale,100*scale]);
  });
  it.each([1, 1.25, 1.5, 2])("maps ink through the actual capture and back from a crop at %s", scale => {
    const size = { width: 800*scale, height: 450*scale };
    const stroke = { displayId: display.id, tool: "pen", points: [screenPoint(display, 80, 120), screenPoint(display, 160, 120)] };
    const plan = picturePlan([stroke, { ...stroke, tool: "laser" }, { ...stroke, displayId: 99 }], display, size, true)!;
    expect(plan.count).toBe(1);
    expect(plan.lines[0]).toEqual([{ x:40*scale,y:60*scale },{ x:80*scale,y:60*scale }]);
    const crop = plan.crop!;
    const point = plan.lines[0][0];
    expect(plan.bounds.x+(point.x-crop.x)*plan.bounds.width/crop.width).toBeCloseTo(stroke.points[0].x);
    expect(plan.bounds.y+(point.y-crop.y)*plan.bounds.height/crop.height).toBeCloseTo(stroke.points[0].y);
    expect(picturePlan([stroke], display, size, false)?.crop).toBeNull();
    expect(picturePlan([{ ...stroke, points: [screenPoint(display,0,0),screenPoint(display,1599,899)] }], display, size, true)?.crop).toBeNull();
  });
  it("anchors a box inside, an underline above and a screen-edge arrow at its visible tip", () => {
    const points = [screenPoint(display, 80, 120), screenPoint(display, 160, 120)];
    expect(markAnchor({tool:"pen", points},display.bounds)).toEqual(screenPoint(display,120,112));
    expect(markAnchor({tool:"rect", points},display.bounds)).toEqual(screenPoint(display,120,120));
    expect(markAnchor({tool:"arrow", points:[...points,{x:800,y:800}]},display.bounds)).toEqual({x:-1,y:599});
    const arrow = { displayId:display.id,tool:"arrow",width:3,points };
    const plan = picturePlan([arrow],display,{width:1600,height:900},true)!;
    expect(plan.bounds.x + plan.bounds.width).toBeGreaterThan(points[1].x + 160);
  });
  it("lands inside a wide closed loop even when its aspect ratio resembles an underline", () => {
    const points = [[0,0],[200,0],[200,15],[0,15],[0,0]].map(([x,y])=>screenPoint(display,x,y));
    expect(markAnchor({tool:"pen",points},display.bounds)).toEqual(screenPoint(display,100,7.5));
  });
  it("erases the top touched stroke, undoes and clears", () => {
    const m = inkModel();
    const line = { displayId: 8, tool: "pen", colour: "red", width: 4, points: [{ x: 0,y: 0 },{ x: 100,y: 100 }] };
    const rect = { ...line, tool: "rect" };
    m.add(line); m.add(rect);
    expect(m.erase({x: 50,y: 100})).toBe(true);
    expect(m.strokes).toEqual([line]);
    expect(m.erase({x: 0,y: 70})).toBe(false);
    expect(m.undo()).toBe(line);
    m.add(rect); m.clear(); expect(m.strokes).toEqual([]);
  });
  it("fades laser samples and never commits them to the model", () => {
    expect([100,850,1600].map(t => laserAlpha(100,t))).toEqual([1,0.5,0]);
    const m = inkModel();
    m.add({ tool: "laser", points: [{x: 1,y: 2}] });
    expect(m.strokes).toEqual([]);
  });
  it("translates every ink control in every dictionary", () => {
    for (const dict of Object.values(DICTIONARIES)) for (const key of labels) {
      expect(dict[`menu.ink.${key}` as keyof typeof dict]).toBeTruthy();
    }
  });
});

function setup({ mount = true, failSecond = false, rejectLoad = false, obstacles = undefined as undefined | ((d: typeof display) => unknown[]) } = {}) {
  const wins: Win[] = [];
  class Win extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), { mainFrame: {}, setWindowOpenHandler() {}, executeJavaScript: vi.fn<() => Promise<unknown[]>>().mockResolvedValue([]), send: vi.fn() });
    destroyed = false;
    constructor(readonly options: { focusable: boolean }) { super(); if (failSecond && wins.length) throw Error(); wins.push(this); }
    setIgnoreMouseEvents = vi.fn();
    setFocusable = vi.fn();
    setContentProtection = vi.fn();
    setVisibleOnAllWorkspaces() {} setAlwaysOnTop() {} showInactive() {} focus = vi.fn(); setBounds = vi.fn(); moveTop = vi.fn(); isVisible() { return true; }
    async loadFile() { if (rejectLoad) throw Error(); } isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; this.emit("closed"); }
  }
  const screen = Object.assign(new EventEmitter(), { getAllDisplays: () => [display, { ...display, id: 9 }],
    getDisplayNearestPoint: () => display, getCursorScreenPoint: () => ({x: 0,y: 0}) });
  const powerMonitor = new EventEmitter(), ipcMain = new EventEmitter(), app = new EventEmitter();
  const savePicture = vi.fn().mockResolvedValue("saved");
  const api = createInk({ savePicture, BrowserWindow: Win, screen, powerMonitor, ipcMain, app, obstacles, hidden: () => false, text: String, showWindow: () => true });
  function control(w: Win, key: string, value?: boolean) {
    ipcMain.emit("ink:control", { sender: w.webContents, senderFrame: w.webContents.mainFrame }, key, value);
  }
  api.toggle();
  if (mount) for (const w of wins) {
    expect(w.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
    control(w,"ready");
    expect(w.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
    control(w,"mounted");
    expect(w.options.focusable).toBe(false);
    expect(w.setFocusable).not.toHaveBeenCalledWith(true);
    expect(w.focus).not.toHaveBeenCalled();
    expect(w.setBounds).toHaveBeenCalledWith(display.bounds);
    expect(w.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false);
  }
  return {api, wins, screen, powerMonitor, control, app, savePicture};
}
describe("ink mouse ownership", () => {
  it("blocks another save on either display until the first finishes", async () => {
    const { control, wins, savePicture } = setup();
    let finish!: (key: string) => void;
    savePicture.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    control(wins[0], "save");
    control(wins[1], "save");
    control(wins[0], "save");
    expect(savePicture).toHaveBeenCalledTimes(1);
    finish("saved");
    await vi.waitFor(() => expect(wins[0].webContents.send).toHaveBeenCalledWith("ink:notice","saved"));
    control(wins[1], "save");
    expect(savePicture).toHaveBeenCalledTimes(2);
  });
  it("keeps a retained ink window click-through if drawing closes during capture", async () => {
    const { control, wins, savePicture, api } = setup();
    control(wins[0], "keep", true);
    savePicture.mockImplementation(async (_display, _win, setCapturing) => {
      setCapturing(true);
      expect(wins[0].setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
      api.stop();
      setCapturing(false);
      return "saved";
    });
    control(wins[0], "save");
    await vi.waitFor(() => expect(wins[0].webContents.send).toHaveBeenCalledWith("ink:notice","saved"));
    expect(wins[0].setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
  });
  it.each([["ENOENT","saveFolder"],["EACCES","saveDenied"],["ENOSPC","saveFull"],["ETOOLBAR","saveToolbar"],["unknown","saveFailed"]])(
    "reports %s on the requesting toolbar, without focusing it", async (code, message) => {
      const { control, wins, savePicture } = setup();
      expect(savePicture).not.toHaveBeenCalled();
      savePicture.mockRejectedValueOnce({code});
      control(wins[1],"save");
      await vi.waitFor(() => expect(wins[1].webContents.send).toHaveBeenCalledWith("ink:notice",message));
      expect(savePicture).toHaveBeenCalledWith(expect.objectContaining({id:9}),wins[1],expect.any(Function));
      expect(wins[1].focus).not.toHaveBeenCalled();
    });

  it("routes changes to the status pill from the reporting overlay to its ink layer", () => {
    const overlay = { webContents: {}, isVisible: () => true, isDestroyed: () => false };
    const placement = inkPlacement(new Map([[display.id, overlay]]), () => null);
    const { api, wins } = setup({ obstacles: placement.forDisplay });
    const report = vi.fn(rects => {
      if (placement.receive(overlay.webContents, rects)) api.refreshPlacement();
    });
    const tick = inkPillReporter(report);
    const pill = { offsetLeft: 800, offsetTop: 10, offsetWidth: 400, offsetHeight: 32 };
    tick(pill as HTMLElement);
    expect(wins[0].webContents.send).toHaveBeenLastCalledWith("ink:obstacles",
      [{ left: 600, top: 10, right: 1000, bottom: 42 }]);
    expect(wins[1].webContents.send).toHaveBeenLastCalledWith("ink:obstacles", []);
    tick(pill as HTMLElement);
    expect(report).toHaveBeenCalledTimes(1);
    expect(placement.receive({}, [])).toBe(false);
    expect(placement.receive(overlay.webContents, null)).toBe(false);
    pill.offsetWidth = 466;
    tick(pill as HTMLElement);
    expect(wins[0].webContents.send).toHaveBeenLastCalledWith("ink:obstacles",
      [{ left: 567, top: 10, right: 1033, bottom: 42 }]);
    placement.receive(overlay.webContents, [{ left: NaN, top: 0, right: 10, bottom: 20 }]);
    expect(placement.forDisplay(display)).toEqual([]);
    tick(null);
    expect(report).toHaveBeenLastCalledWith([]);
    api.dispose();
  });

  it("uses kept strokes as a group once when the newest is at most 60 seconds old", async () => {
    const {api,wins,control} = setup();
    control(wins[0],"keep",true); api.stop();
    const stroke = { displayId:8, tool:"pen", points:[{x:0,y:0}], changedAt:90_000 };
    const older = { ...stroke, displayId:9, changedAt:19_000 };
    wins[0].webContents.executeJavaScript.mockResolvedValue([stroke]);
    wins[1].webContents.executeJavaScript.mockResolvedValue([older]);
    expect(await api.snapshot({previous:0, started:150_000})).toEqual([stroke, older]);
    expect(await api.snapshot({previous:19_000, started:100_000})).toEqual([stroke]);
    expect(await api.snapshot({previous:100_000, started:100_010})).toEqual([]);
    expect(await api.snapshot({previous:0, started:151_000})).toEqual([]);
  });
  it("continues unmarked on a hung or reloading renderer", async () => {
    const {api,wins} = setup();
    vi.useFakeTimers();
    try {
      wins[0].webContents.executeJavaScript.mockReturnValueOnce(new Promise(() => {}))
        .mockRejectedValueOnce(Error("reloading"));
      const window = {previous:0, started:100};
      const read = api.snapshot(window);
      await vi.advanceTimersByTimeAsync(150);
      expect(await read).toEqual([]);
      expect(await api.snapshot(window)).toEqual([]);
    } finally { vi.useRealTimers(); }
  });
  it.each(["shortcut","close","render-process-gone","unresponsive","display-added","display-removed",
    "display-metrics-changed","suspend","lock-screen","before-quit"])("releases both displays on %s", reason => {
    const {api,wins,screen,powerMonitor,control,app} = setup();
    const w = wins[0];
    if (reason === "shortcut") api.toggle();
    else if (reason === "close") control(w,"close");
    else if (reason === "unresponsive") w.emit(reason);
    else if (reason === "render-process-gone") w.webContents.emit(reason);
    else if (reason.startsWith("display")) screen.emit(reason, {}, { ...display, bounds: { ...display.bounds, x: 0 } }, ["bounds"]);
    else if (reason === "before-quit") app.emit(reason);
    else powerMonitor.emit(reason);
    expect(api.active()).toBe(false);
    for (const layer of wins) {
      expect(layer.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
      expect(layer.destroyed).toBe(true);
      expect(layer.setFocusable).not.toHaveBeenCalled();
    }
  });
  it.each([true,false])("ends drawing and releases the mouse when OK Filow is disabled with keep=%s", keep => {
    const { api, wins, control } = setup();
    control(wins[0],"keep",keep);
    api.setEnabled(false);
    expect(api.active()).toBe(false);
    for (const w of wins) {
      expect(w.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
      expect(w.destroyed).toBe(!keep);
    }
  });
  it("leaves Escape with the presenter and preserves active and kept ink on a work area change", () => {
    const {api,wins,control,screen} = setup();
    const event = { preventDefault: vi.fn() };
    wins[0].webContents.emit("before-input-event", event, {type:"keyDown",key:"Escape"});
    expect(event.preventDefault).not.toHaveBeenCalled();
    control(wins[0],"keep",true);
    screen.emit("display-metrics-changed", {}, display, ["workArea","rotation","bounds","scaleFactor"]);
    expect(api.active()).toBe(true);
    api.stop();
    screen.emit("display-metrics-changed", {}, display, ["workArea"]);
    expect(wins.every(w => !w.destroyed)).toBe(true);
    screen.emit("display-metrics-changed", {}, { ...display, scaleFactor: 2 }, ["scaleFactor"]);
    expect(wins.every(w => w.destroyed)).toBe(true);
  });
  it("releases a partially constructed display set on native or load failure", async () => {
    for (const options of [{failSecond:true},{rejectLoad:true}]) {
      const {api,wins} = setup({...options,mount:false});
      await Promise.resolve();
      expect(api.active()).toBe(false);
      expect(wins.every(w => w.destroyed)).toBe(true);
      for (const w of wins) expect(w.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
    }
  });
  it("ignores a late mount after a fast double toggle", () => {
    const {api,wins,control} = setup({mount:false});
    api.toggle();
    for (const w of wins) {
      control(w,"ready"); control(w,"mounted");
      expect(w.destroyed).toBe(true);
      expect(w.setIgnoreMouseEvents).not.toHaveBeenCalledWith(false);
    }
  });
  it("raises mounted ink above later assistant visuals and routes keyboard choices per display", () => {
    const {api,wins} = setup();
    api.raise();
    for (const w of wins) expect(w.moveTop).toHaveBeenCalledOnce();
    api.menu()[0].submenu[1].submenu[0].submenu[1].click();
    expect(wins[1].webContents.send).toHaveBeenCalledWith("ink:command","marker");
    expect(wins[0].webContents.send).not.toHaveBeenCalledWith("ink:command","marker");
    api.menu()[0].submenu[1].submenu.find((item: {label:string}) => item.label === "save").click();
    expect(wins[1].webContents.send).toHaveBeenCalledWith("ink:command","save");
    api.stop();
    expect(api.menu()).toEqual([]);
  });
  it("keeps opted-in ink passive and discards retained layers on lock", () => {
    const {wins,api,control,powerMonitor} = setup();
    control(wins[0],"keep",true); api.stop();
    for (const w of wins) {
      expect(w.destroyed).toBe(false);
      expect(w.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
      expect(w.webContents.send).toHaveBeenLastCalledWith("ink:active",false);
    }
    api.toggle(); expect(wins).toHaveLength(2);
    powerMonitor.emit("lock-screen");
    expect(wins.every(w => w.destroyed)).toBe(true);
  });
});
