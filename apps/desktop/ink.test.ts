import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { inkModel, screenPoint, viewport, laserAlpha } from "./ink/model.mjs";
import { DICTIONARIES } from "../../packages/core/src/i18n";
const { createInk, labels } = createRequire(import.meta.url)("./ink/controller");
const display = { id: 8, bounds: { x: -1600, y: -300, width: 1600, height: 900 } };

describe("screen ink", () => {
  it.each([1,1.25,1.5,2])("maps local DIP samples to the same physical pixel at scale %s", scale => {
    const p = screenPoint(display, 40, 100);
    const v = viewport(display, scale);
    expect(p).toEqual({ x: -1560, y: -200 });
    expect(v.width).toBe(1600*scale);
    expect([p.x*scale + v.transform[4], p.y*scale + v.transform[5]]).toEqual([40*scale,100*scale]);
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

function setup() {
  const wins: Win[] = [];
  class Win extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), { mainFrame: {}, setWindowOpenHandler() {}, send: vi.fn() });
    destroyed = false;
    constructor() { super(); wins.push(this); }
    setIgnoreMouseEvents = vi.fn();
    setFocusable = vi.fn();
    setContentProtection = vi.fn();
    setVisibleOnAllWorkspaces() {} setAlwaysOnTop() {} showInactive() {} focus() {}
    async loadFile() {} isDestroyed() { return this.destroyed; }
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
  for (const w of wins) {
    expect(w.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
    control(w,"ready");
    expect(w.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
    control(w,"mounted");
    expect(w.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false);
  }
  return {api, wins, screen, powerMonitor, control, app};
}
describe("ink mouse ownership", () => {
  it.each(["shortcut","Escape","close","render-process-gone","unresponsive","display-added","display-removed",
    "display-metrics-changed","suspend","lock-screen","before-quit"])("releases both displays on %s", reason => {
    const {api,wins,screen,powerMonitor,control,app} = setup();
    const w = wins[0];
    if (reason === "shortcut") api.toggle();
    else if (reason === "Escape") w.webContents.emit("before-input-event",{preventDefault() {}},{type:"keyDown",key:"Escape"});
    else if (reason === "close") control(w,"close");
    else if (reason === "unresponsive") w.emit(reason);
    else if (reason === "render-process-gone") w.webContents.emit(reason);
    else if (reason.startsWith("display")) screen.emit(reason);
    else if (reason === "before-quit") app.emit(reason);
    else powerMonitor.emit(reason);
    expect(api.active()).toBe(false);
    for (const layer of wins) {
      expect(layer.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
      expect(layer.destroyed).toBe(true);
    }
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
