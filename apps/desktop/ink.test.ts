import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { inkModel, screenPoint, viewport, laserAlpha } from "./ink/model.mjs";
import { picturePlan } from "./ink/picture.mjs";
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

function setup({ mount = true, failSecond = false, rejectLoad = false } = {}) {
  const wins: Win[] = [];
  class Win extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), { mainFrame: {}, setWindowOpenHandler() {}, send: vi.fn() });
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
  const api = createInk({ BrowserWindow: Win, screen, powerMonitor, ipcMain, app, hidden: () => false, text: String, showWindow: () => true });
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
  return {api, wins, screen, powerMonitor, control, app};
}
describe("ink mouse ownership", () => {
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
