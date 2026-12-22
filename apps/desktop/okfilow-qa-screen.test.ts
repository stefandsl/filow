import { pilotOnly } from "./cu-packaging-fixture";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// FILOW_OKF_QA_SCREEN (okfilow.js): a measured run's synthetic screen. The real screen is never read,
// no overlay is ever built or shown, and the pointer and the pen send nothing. Checked here on OK
// Filow itself, with Electron replaced by a fake that counts what it is asked to do.
const require = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "okf-qa-screen-"));
const screenDir = path.join(tmp, "screens");
fs.mkdirSync(screenDir);
for (const n of ["001", "002"]) {
  fs.writeFileSync(path.join(screenDir, `${n}.png`), "png");
  fs.writeFileSync(path.join(screenDir, `${n}.json`), JSON.stringify({ elements: [{ name: `Pay now ${n}`, screen: 1, x1: 10, y1: 20, x2: 30, y2: 40 }] }));
}
fs.writeFileSync(path.join(screenDir, "notes.txt"), "not a picture");

const counts = { windows: 0, shown: 0, displays: 0, cursor: 0, sources: 0 };
/** Protection changes and screen reads, in order (each window adds its own "on"/"off"). */
const events: string[] = [];
/** The contents of every window made, so the test can find the panel's. */
const contentsMade: FakeContents[] = [];
const fakeImage = (w: number, h: number): Record<string, unknown> => ({
  getSize: () => ({ width: w, height: h }),
  resize: ({ width }: { width: number }) => fakeImage(width, Math.round((h * width) / w)),
  toJPEG: (q: number) => Buffer.from(`jpeg${w}x${h}q${q}`),
  crop: () => fakeImage(w, h),
  toBitmap: () => Buffer.from("pixels"),
  isEmpty: () => false,
});
class FakeContents {
  mainFrame = { url: "" };
  sent: string[] = [];
  id = Math.floor(Math.random() * 1e9);
  getURL() { return this.mainFrame.url; }
  isDestroyed() { return false; }
  isLoading() { return false; }
  on() {}
  once() {}
  focus() {}
  setWindowOpenHandler() {}
  send(channel: string) { this.sent.push(channel); }
}
class FakeWindow {
  webContents = new FakeContents();
  visible = false;
  /** Every window made, and how often its size and mouse rule were set. */
  static all: FakeWindow[] = [];
  placed = 0;
  mouseSet = 0;
  constructor() { counts.windows++; contentsMade.push(this.webContents); FakeWindow.all.push(this); }
  loadURL(u: string) { this.webContents.mainFrame.url = u; }
  show() { counts.shown++; this.visible = true; }
  showInactive() { counts.shown++; this.visible = true; events.push("show"); }
  isVisible() { return this.visible; }
  isDestroyed() { return false; }
  getSize() { return [380, 520]; }
  getBounds() { return { x: 0, y: 0, width: 1920, height: 1080 }; }
  setContentProtection(on: boolean) { events.push(on ? "on" : "off"); }
  setPosition() {}
  setBounds() { this.placed++; }
  setIgnoreMouseEvents() { this.mouseSet++; }
  setAlwaysOnTop() {}
  setVisibleOnAllWorkspaces() {}
  on() {}
  once() {}
  hide() { this.visible = false; events.push("hide"); }
  focus() {}
  isFocused() { return true; }
  blur() {}
  moveTop() {}
  destroy() {}
  static fromWebContents() { return null; }
}
const display = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 }, size: { width: 1920, height: 1080 }, scaleFactor: 1 };
const ipcOn = new Map<string, (...a: unknown[]) => unknown>();
const ipcHandle = new Map<string, (...a: unknown[]) => unknown>();
const fakeElectron = {
  app: { on() {}, isPackaged: false, getPath: () => tmp },
  BrowserWindow: FakeWindow,
  Tray: class { constructor() { counts.windows++; } setToolTip() {} on() {} setContextMenu() {} getBounds() { return { x: 0, y: 0, width: 0, height: 0 }; } destroy() {} },
  Menu: { buildFromTemplate: () => ({}) },
  screen: {
    getAllDisplays: () => { counts.displays++; return [display]; },
    getCursorScreenPoint: () => { counts.cursor++; return { x: 5, y: 5 }; },
    getDisplayNearestPoint: () => display,
    on() {},
  },
  desktopCapturer: { getSources: vi.fn(async () => { counts.sources++; return []; }) },
  ipcMain: { on: (c: string, f: (...a: unknown[]) => unknown) => ipcOn.set(c, f), handle: (c: string, f: (...a: unknown[]) => unknown) => ipcHandle.set(c, f) },
  globalShortcut: { register: () => false, registerAll() {}, isRegistered: () => false, unregister() {}, unregisterAll() {} },
  nativeImage: { createFromPath: () => fakeImage(1920, 1080) },
  shell: { openExternal: async () => {}, openPath: async () => "" },
  systemPreferences: {},
  powerMonitor: { on() {} },
};

type Api = { togglePanel: () => void };
type Shot = { images: string[]; pictureIds?: string[]; screens: unknown[]; displays: unknown[]; marked: unknown[]; selected: string; elements: unknown[] };
let api: Api;
let event: { sender: FakeContents; senderFrame: { url: string } };
let created: { createQaScreen: (dir: string, deps: Record<string, unknown>) => { count: number; capture: (images: boolean, maxWidth?: number) => Shot } };
const lines: string[] = [];
const settings = { okFilow: { enabled: true, seeScreen: "auto", provider: "local" } };
const loader = Module as unknown as { _load: (r: string, ...rest: unknown[]) => unknown };
const original = loader._load;

beforeAll(() => {
  loader._load = function (request: string, ...rest: unknown[]) {
    if (request === "electron") return fakeElectron;
    if (request === "./okfilow-selection") return { readSelection: async () => "" };
    return original.call(this, request, ...rest);
  };
  process.env.FILOW_OKF_QA_SCREEN = screenDir;
  initialize();
});
function initialize(overrides: Record<string, unknown> = {}) {
  delete require.cache[require.resolve("./okfilow.js")];
  const okf = require("./okfilow.js") as { createOkFilow: (deps: Record<string, unknown>) => Api } & typeof created;
  created = okf;
  api = okf.createOkFilow({
    appUrl: "http://127.0.0.1:4811", getSettings: () => settings, saveSettings: () => {}, iconPath: "", logLine: (l: string) => lines.push(l),
    sttLocal: { modelReady: () => false }, userData: tmp, menuText: (k: string) => k, isOffline: () => true, elementReader: null, foreground: () => null,
    dictation: { status: () => ({ enabled: false, chord: "" }), cfg: () => ({ enabled: false }), onChange() {}, activeChord: () => null, diag: { mark() {} } },
    ...overrides,
  });
  api.togglePanel();
  const sender = contentsMade.at(-1)!;
  return { sender, senderFrame: sender.mainFrame };
}
afterAll(() => {
  loader._load = original;
  delete process.env.FILOW_OKF_QA_SCREEN;
  // only the folder this file made
  if (path.basename(tmp).startsWith("okf-qa-screen-") && path.dirname(tmp) === path.resolve(os.tmpdir())) fs.rmSync(tmp, { recursive: true, force: true });
});

describe("FILOW_OKF_QA_SCREEN: OK Filow's synthetic screen", () => {
  it("captures the next picture each time, through the real resize and JPEG quality, with its names, and never reads the screen", async () => {
    const windowsBefore = counts.windows;
    const capture = ipcHandle.get("okfilow:capture")!;
    // the panel's own page is the trusted sender (okfilowSender)
    const panelContents = findPanel();
    event = { sender: panelContents, senderFrame: panelContents.mainFrame };
    const before = { displays: counts.displays, cursor: counts.cursor };
    const a = (await capture(event, { images: true })) as Shot;
    const b = (await capture(event, { images: true })) as Shot;
    const c = (await capture(event, { images: true })) as Shot;
    const display1 = { index: 1, id: "qa-screen", bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
    expect(a).toEqual({
      images: [`data:image/jpeg;base64,${Buffer.from("jpeg512x288q72").toString("base64")}`],
      screens: [{ index: 1, width: 512, height: 288, cursor: true }],
      displays: [display1], marked: [], selected: "",
      elements: [{ name: "Pay now 001", screen: 1, x1: 10, y1: 20, x2: 30, y2: 40 }],
    });
    expect((b.elements[0] as { name: string }).name).toBe("Pay now 002");
    expect((c.elements[0] as { name: string }).name).toBe("Pay now 001");
    expect(fakeElectron.desktopCapturer.getSources).not.toHaveBeenCalled();
    expect(counts.sources).toBe(0);
    expect({ displays: counts.displays, cursor: counts.cursor }).toEqual(before);
    expect(counts.windows).toBe(windowsBefore);
  });

  it("with the eye closed, takes no picture and no names, on the same screen and display", async () => {
    const d = (await ipcHandle.get("okfilow:capture")!(event, { images: false })) as Shot;
    expect(d).toEqual({ images: [], screens: [{ index: 1, width: 512, height: 288, cursor: true }], displays: [{ index: 1, id: "qa-screen", bounds: { x: 0, y: 0, width: 1920, height: 1080 } }], marked: [], selected: "", elements: [] });
  });

  it("builds and shows no overlay, and the pointer and the pen send nothing", async () => {
    const windowsBefore = counts.windows;
    const shownBefore = counts.shown;
    // a question being answered would show the overlays; a talk press would catch the mouse
    await ipcHandle.get("okfilow:setMode")!(event, "thinking", {});
    ipcOn.get("okfilow:point")!(event, [{ x: 10, y: 10, label: "Pay now" }]);
    ipcOn.get("okfilow:draw")!(event, [{ kind: "circle", x: 10, y: 10, r: 20, label: "Pay now" }]);
    ipcOn.get("okfilow:cards")!(event, []);
    await ipcHandle.get("okfilow:setMode")!(event, "idle", {});
    expect(counts.windows).toBe(windowsBefore);
    expect(counts.shown).toBe(shownBefore);
    expect(lines.filter((l) => /qa (points|overlays shown)/.test(l))).toEqual([]);
  });

  it.each(["cloud", "freellm"])("preserves the online %s image and screen dimensions", async (provider) => {
    settings.okFilow.provider = provider;
    try {
      const shot = await ipcHandle.get("okfilow:capture")!(event, { images: true }) as Shot;
      expect(shot.images).toEqual(["data:image/jpeg;base64," + Buffer.from("jpeg1024x576q72").toString("base64")]);
      expect(shot.screens).toEqual([{ index: 1, width: 1024, height: 576, cursor: true }]);
      expect(shot.displays).toEqual([{ index: 1, id: "qa-screen", bounds: { x: 0, y: 0, width: 1920, height: 1080 } }]);
    } finally { settings.okFilow.provider = "local"; }
  });

  it("returns the ordinary capture bytes, bounds and metadata when the ink snapshot is empty", async () => {
    const load = loader._load;
    const snapshot = vi.fn<() => Promise<Array<{displayId:number}>>>().mockResolvedValue([]);
    loader._load = function (request, ...rest) {
      if (request === "./ink/controller") return { createInk: () => ({ snapshot,
        withoutLayer: (capture: () => unknown) => capture(), active: () => false, menu: () => [] }) };
      return load.call(this, request, ...rest);
    };
    vi.stubEnv("FILOW_OKF_QA_SCREEN", "");
    const sources = vi.spyOn(fakeElectron.desktopCapturer, "getSources")
      .mockResolvedValue([{ display_id: "1", thumbnail: fakeImage(1920,1080) }] as never[]);
    try {
      const evt = initialize();
      const capture = ipcHandle.get("okfilow:capture")!;
      const preview = await capture(evt, { images: true, preview: true });
      const shot = await capture(evt, { images: true });
      // each picture gets its own id when it is taken (the answer log saves by it): the rest is the same
      const uuid = expect.stringMatching(/^[0-9a-f-]{36}$/);
      expect((preview as Shot).pictureIds).toEqual([uuid]);
      expect((preview as Shot).pictureIds).not.toEqual((shot as Shot).pictureIds);
      expect({ ...(preview as Shot), pictureIds: [] }).toEqual({ ...(shot as Shot), pictureIds: [] });
      expect(snapshot.mock.calls).toEqual([
        [expect.objectContaining({ previous: 0 })], [expect.objectContaining({ previous: 0 })],
      ]);
      expect(shot).toEqual({ images: ["data:image/jpeg;base64," + Buffer.from("jpeg512x288q72").toString("base64")], pictureIds: [uuid],
        screens: [{ index: 1, width: 512, height: 288, cursor: true }],
        displays: [{ index: 1, id: display.id, bounds: display.bounds }], selected: "", marked: [], elements: [], still: [expect.stringMatching(/^[0-9a-f]{64}$/)],
        // no screen names helper in this test: on Windows the picture may not leave the PC
        ...(process.platform === "win32" ? { holdIfLeaves: "missing" } : {}) });
      snapshot.mockResolvedValueOnce([{displayId:2}]);
      const elsewhere = await ipcHandle.get("okfilow:capture")!(evt, { images:true });
      expect(elsewhere).toEqual({ ...(shot as Shot), pictureIds: [uuid], inkOffScreen:true });
    } finally { loader._load = load; sources.mockRestore(); vi.unstubAllEnvs(); event = initialize(); }
  });

  it("drops a black early picture without failing, and keeps a black picture taken for the question", async () => {
    const load = loader._load;
    loader._load = function (request, ...rest) {
      if (request === "./ink/controller") return { createInk: () => ({ snapshot: async () => [],
        withoutLayer: (capture: () => unknown) => capture(), active: () => false, menu: () => [] }) };
      return load.call(this, request, ...rest);
    };
    vi.stubEnv("FILOW_OKF_QA_SCREEN", "");
    const black = { ...fakeImage(1920, 1080), resize: () => ({ ...fakeImage(512, 288), toBitmap: () => Buffer.alloc(512 * 288 * 4) }) };
    const sources = vi.spyOn(fakeElectron.desktopCapturer, "getSources").mockResolvedValue([{ display_id: "1", thumbnail: black }] as never[]);
    try {
      const evt = initialize();
      const capture = ipcHandle.get("okfilow:capture")!;
      const before = lines.length;
      const early = await capture(evt, { images: true, preview: true }) as Shot;
      expect(early.images).toEqual([]);
      expect(lines.slice(before).filter((l) => /early picture black/.test(l))).toHaveLength(1);
      const shot = await capture(evt, { images: true }) as Shot;
      expect(shot.images).toHaveLength(1);
    } finally { loader._load = load; sources.mockRestore(); vi.unstubAllEnvs(); event = initialize(); }
  });

  it("retakes a black picture once with the overlays hidden, and hides them for every later picture", async () => {
    const load = loader._load;
    loader._load = function (request, ...rest) {
      if (request === "./ink/controller") return { createInk: () => ({ snapshot: async () => [],
        withoutLayer: (capture: () => unknown) => capture(), active: () => false, menu: () => [], raise() {}, setEnabled() {} }) };
      return load.call(this, request, ...rest);
    };
    vi.stubEnv("FILOW_OKF_QA_SCREEN", "");
    const black = { ...fakeImage(1920, 1080), toBitmap: () => Buffer.alloc(64 * 4) };
    let reads = 0;
    const sources = vi.spyOn(fakeElectron.desktopCapturer, "getSources").mockImplementation(async () => {
      events.push("read"); reads++;
      return [{ display_id: "1", thumbnail: reads === 1 ? black : fakeImage(1920, 1080) }] as never[];
    });
    // Each window adds its own step: repeats in a row are one step.
    const steps = () => events.filter((e, i) => e !== events[i - 1]).join(" ");
    try {
      const evt = initialize();
      const capture = ipcHandle.get("okfilow:capture")!;
      const before = lines.length;
      await ipcHandle.get("okfilow:setMode")!(evt, "thinking", {}); // the overlays: more than one window
      events.length = 0;
      const shot = await capture(evt, { images: true }) as Shot;
      expect(events.indexOf("read")).toBeGreaterThan(1);
      expect(shot.images).toEqual(["data:image/jpeg;base64," + Buffer.from("jpeg512x288q72").toString("base64")]);
      expect(steps()).toBe("on read hide read show on");
      expect(lines.slice(before).filter((l) => /picture black: overlays hidden for pictures/.test(l))).toHaveLength(1);
      events.length = 0;
      await capture(evt, { images: true });
      expect(steps()).toBe("on hide read show on");
      expect(reads).toBe(3);
      // Two pictures at once share one hide: the overlays do not come back while either one reads.
      events.length = 0;
      await Promise.all([capture(evt, { images: true }), capture(evt, { images: true })]);
      const firstRead = events.indexOf("read"), lastRead = events.lastIndexOf("read");
      expect(events.slice(firstRead, lastRead)).not.toContain("show");
      expect(events.slice(lastRead)).toContain("show");
      // The overlays put away during a picture (idle, Escape, Stop) stay away after it.
      sources.mockImplementationOnce(async () => {
        events.push("read"); reads++;
        await ipcHandle.get("okfilow:setMode")!(evt, "idle", {});
        await ipcHandle.get("okfilow:configure")!(evt, {}); // idle: the overlays go now, not after the fade
        return [{ display_id: "1", thumbnail: fakeImage(1920, 1080) }] as never[];
      });
      events.length = 0;
      await capture(evt, { images: true });
      expect(events.slice(events.indexOf("read"))).not.toContain("show");
      // Once screenshots may see the windows, nothing is hidden for a picture any more.
      await ipcHandle.get("okfilow:setMode")!(evt, "thinking", {});
      (settings.okFilow as Record<string, unknown>).allowScreenshots = true;
      events.length = 0;
      await capture(evt, { images: true });
      expect(events).not.toContain("hide");
      delete (settings.okFilow as Record<string, unknown>).allowScreenshots;
      // Windows the user lets screenshots see were not protected: a black picture is the screen, taken once.
      (settings.okFilow as Record<string, unknown>).allowScreenshots = true;
      const evt2 = initialize();
      reads = 0; events.length = 0;
      const plain = await ipcHandle.get("okfilow:capture")!(evt2, { images: true }) as Shot;
      expect([reads, steps(), plain.images.length]).toEqual([1, "on read off", 1]);
    } finally { delete (settings.okFilow as Record<string, unknown>).allowScreenshots; loader._load = load; sources.mockRestore(); vi.unstubAllEnvs(); event = initialize(); }
  });

  it("retakes each black picture of two at once, puts the overlays back fully, and leaves them up for a screen that is black", async () => {
    const load = loader._load;
    let raises = 0;
    loader._load = function (request, ...rest) {
      if (request === "./ink/controller") return { createInk: () => ({ snapshot: async () => [],
        withoutLayer: (capture: () => unknown) => capture(), active: () => false, menu: () => [], raise() { raises++; }, setEnabled() {} }) };
      return load.call(this, request, ...rest);
    };
    vi.stubEnv("FILOW_OKF_QA_SCREEN", "");
    const blackImage = (): Record<string, unknown> => ({ ...fakeImage(1920, 1080), toBitmap: () => Buffer.alloc(64 * 4),
      toJPEG: () => Buffer.from("black"), resize: () => blackImage(), crop: () => blackImage() });
    const blackShot = "data:image/jpeg;base64," + Buffer.from("black").toString("base64");
    // As on the VM: the picture is black while an overlay is up, or when the screen itself is black.
    let screenBlack = false;
    let reads = 0;
    let slowRead = 0;
    let asleep = false; // a second screen that is always black
    let from = FakeWindow.all.length; // the windows of the current initialize
    const sources = vi.spyOn(fakeElectron.desktopCapturer, "getSources").mockImplementation(async () => {
      events.push("read"); reads++;
      const up = FakeWindow.all.slice(from).some((w) => w.visible && w.webContents.getURL().includes("/okfilow/overlay"));
      // Both pictures read at once; the second one's first read ends after the first picture was taken again.
      await new Promise((r) => setTimeout(r, slowRead === reads ? 250 : 5));
      const first = { display_id: "1", thumbnail: screenBlack || up ? blackImage() : fakeImage(1920, 1080) };
      return (asleep ? [first, { display_id: "2", thumbnail: blackImage() }] : [first]) as never[];
    });
    try {
      // A black screen: one retake each time, the overlays never kept away.
      screenBlack = true;
      let evt = initialize();
      let capture = ipcHandle.get("okfilow:capture")!;
      await ipcHandle.get("okfilow:setMode")!(evt, "thinking", {});
      const before = lines.length;
      for (let i = 0; i < 2; i++) {
        reads = 0; events.length = 0;
        expect(((await capture(evt, { images: true })) as Shot).images).toEqual([blackShot]);
        expect(reads).toBe(2);
        expect(events.filter((e) => e !== "on")[0]).not.toBe("hide"); // not hidden before the first read
      }
      expect(lines.slice(before).filter((l) => /picture black: overlays hidden/.test(l))).toEqual([]);
      // Two pictures at once, both black: each is taken again with the overlays away.
      screenBlack = false;
      from = FakeWindow.all.length;
      evt = initialize();
      capture = ipcHandle.get("okfilow:capture")!;
      await ipcHandle.get("okfilow:setMode")!(evt, "thinking", {});
      const overlays = FakeWindow.all.slice(from).filter((w) => w.visible && w.webContents.getURL().includes("/okfilow/overlay"));
      expect(overlays.length).toBeGreaterThan(0);
      const placed = overlays.map((w) => w.placed), mouse = overlays.map((w) => w.mouseSet), raised = raises;
      reads = 0; slowRead = 2;
      const shots = await Promise.all([capture(evt, { images: true }), capture(evt, { images: true })]) as Shot[];
      expect(shots.map((s) => s.images.length)).toEqual([1, 1]);
      expect(shots.flatMap((s) => s.images)).not.toContain(blackShot);
      // Back on screen through the show steps: size, mouse rule, the drawing layer on top.
      expect(overlays.every((w) => w.visible)).toBe(true);
      overlays.forEach((w, i) => { expect(w.placed).toBeGreaterThan(placed[i]); expect(w.mouseSet).toBeGreaterThan(mouse[i]); });
      expect(raises).toBeGreaterThan(raised);
      // Two screens, one asleep: the screen the hidden overlays cleared is enough to keep hiding them.
      asleep = true; slowRead = 0;
      from = FakeWindow.all.length;
      evt = initialize();
      capture = ipcHandle.get("okfilow:capture")!;
      await ipcHandle.get("okfilow:setMode")!(evt, "thinking", {});
      await capture(evt, { images: true });
      events.length = 0;
      await capture(evt, { images: true });
      expect(events.filter((e) => e !== "on")[0]).toBe("hide");
    } finally { loader._load = load; sources.mockRestore(); vi.unstubAllEnvs(); event = initialize(); }
  });

  it("does not enlarge small captures or rescale normalized target rectangles", () => {
    const reader = created.createQaScreen(screenDir, { nativeImage: { createFromPath: () => fakeImage(320, 180) } });
    const shot = reader.capture(true, 512);
    expect(shot.screens).toEqual([{ index: 1, width: 320, height: 180, cursor: true }]);
    expect(shot.elements[0]).toMatchObject({ x1: 10, y1: 20, x2: 30, y2: 40 });
    const src = fs.readFileSync(new URL("./okfilow.js", import.meta.url), "utf8");
    expect(src).toContain('if (size.width > maxWidth) img = img.resize({ width: maxWidth, quality: "good" });');
    expect(src).toContain('qaScreen.capture(wantImages, maxWidth)');
  });

  it("is ignored outside a QA build", () => {
    const src = fs.readFileSync(new URL("./okfilow.js", import.meta.url), "utf8");
    expect(src).toMatch(/const QA_SCREEN = QA_ALLOWED \? process\.env\.FILOW_OKF_QA_SCREEN \|\| "" : "";/);
  });

  it("refuses a folder without pictures, and counts only NNN.png", () => {
    expect(created.createQaScreen(screenDir, { nativeImage: fakeElectron.nativeImage }).count).toBe(2);
    expect(() => created.createQaScreen(tmp, { nativeImage: fakeElectron.nativeImage })).toThrow(/no NNN\.png/);
  });
});

/** The panel window togglePanel built: the only window on an /okfilow/panel page. */
function findPanel(): FakeContents {
  const found = contentsMade.find((c) => c.mainFrame.url.endsWith("/okfilow/panel"));
  if (!found) throw new Error("panel not built");
  return found;
}

describe("computer-use panel IPC", () => {
  const consent = { "computeruse:google/gemini-computer-use": { state: "granted" } };
  const pilot = new Set(pilotOnly.map(name => "./" + name.slice(0, -3)));

  it("starts with every pilot module absent and answers the panel", async () => {
    const load = loader._load;
    const config = { enabled: true, computerUse: false, consent };
    const requests: string[] = [];
    try {
      loader._load = function (request, ...rest) {
        if (pilot.has(request)) { requests.push(request); throw new Error("Missing " + request); }
        return load.call(this, request, ...rest);
      };
      const evt = initialize({ getSettings: () => ({ okFilow: config }), isOffline: () => false });
      const start = ipcHandle.get("okfilow:cu:start")!;
      expect(await start(evt, "Choose Next", 17)).toEqual({ ok: false, reason: "disabled" });
      expect(requests).toEqual([]);
      const asset = ipcHandle.get("okfilow:cu:asset")!;
      expect(await asset(evt, "status")).toBeNull();
      expect(await asset(evt, "install")).toEqual({ ok: false, reason: "unavailable" });
      config.computerUse = true;
      expect(await start(evt, "Choose Next", 17)).toEqual({ ok: false, reason: "unavailable" });
    } finally { loader._load = load; }
  });

  it("Offline stops the running app control and agent jobs, and refuses new ones", async () => {
    const load = loader._load;
    const observer = { inspectTarget: vi.fn(() => new Promise<object>(() => {})), abort: vi.fn() };
    const jobs = { start: vi.fn(() => ({ id: "a", title: "x" })), dispose: vi.fn(), list: () => [], stop: vi.fn(), remove: vi.fn() };
    const config = { enabled: true, computerUse: true, computerUseDriver: "filow", consent: { ...consent, "agent:openai": { state: "granted" }, "agent:codex": { state: "granted" } } };
    let offline = false; const wakeFail = vi.fn();
    try {
      const realDriver = require("./action-driver"), realAgents = require("./okfilow-agents"), realOut = require("./okfilow-outbound"), realWake = require("./wake");
      loader._load = function (request, ...rest) {
        if (request === "./action-driver") return { ...realDriver, createWindowsActionDriver: () => observer };
        if (request === "./agent-desktop-asset") return { agentDesktopAsset: () => ({}) };
        if (request === "./okfilow-agents") return { ...realAgents, createAgents: () => jobs, resolveCli: () => "codex.exe" };
        if (request === "./okfilow-outbound") return { ...realOut, agentGranted: () => true };
        if (request === "./wake") return { ...realWake, createWake: (deps: unknown) => { const w = realWake.createWake(deps); return { ...w, status: () => ({ ...w.status(), phase: "downloading" }), fail: wakeFail }; } };
        return load.call(this, request, ...rest);
      };
      const evt = initialize({ getSettings: () => ({ okFilow: config }), isOffline: () => offline, computerUsePlanner: {} });
      const agent = (text: string) => ipcHandle.get("okfilow:agent:start")!(evt, text, "");
      expect(await agent("agent, write a note")).toEqual({ id: "a", title: "x" });
      void ipcHandle.get("okfilow:cu:start")!(evt, "Choose Next", 17);
      expect(observer.inspectTarget).toHaveBeenCalledOnce();
      offline = true;
      (api as unknown as { offlineChanged: () => void }).offlineChanged();
      expect(observer.abort).toHaveBeenCalledOnce();
      expect(jobs.dispose).toHaveBeenCalledOnce();
      expect(wakeFail, "the wake word's download").toHaveBeenCalledOnce();
      expect(evt.sender.sent).toContain("okfilow:config");
      expect(await agent("agent, write a note")).toEqual({ offline: true });
      expect(await agent("what is this?")).toBeNull();
      expect(jobs.start).toHaveBeenCalledOnce();
      expect(await ipcHandle.get("okfilow:cu:start")!(evt, "Choose Next", 17)).toEqual({ ok: false, reason: "offline_mode" });
      offline = false;
      (api as unknown as { offlineChanged: () => void }).offlineChanged();
      expect(jobs.dispose, "going online again stops nothing").toHaveBeenCalledOnce();
    } finally { loader._load = load; }
  });

  it("supersedes on the active controller and switches drivers once idle", async () => {
    const load = loader._load;
    const realDriver = require("./action-driver");
    let unblock!: (target: object) => void;
    const waiting = new Promise<object>(resolve => { unblock = resolve; });
    const target = { ok: false };
    const observer = { inspectTarget: vi.fn().mockReturnValueOnce(waiting).mockResolvedValue(target), abort: vi.fn() };
    const headless = { inspectTarget: vi.fn().mockResolvedValue(target), finishTurn: vi.fn() };
    const windows = vi.fn(() => observer);
    const agent = vi.fn(() => headless);
    const verifiedExe = vi.fn().mockReturnValueOnce("fixture.exe").mockImplementation(() => { throw new Error("integrity"); });
    const config = { enabled: true, computerUse: true, computerUseDriver: "filow", consent };
    try {
      loader._load = function (request, ...rest) {
        if (request === "./action-driver") return { ...realDriver, createWindowsActionDriver: windows };
        if (request === "./agent-desktop-driver") return { createAgentDesktopDriver: agent };
        if (request === "./agent-desktop-asset") return { agentDesktopAsset: () => ({ verifiedExe }) };
        return load.call(this, request, ...rest);
      };
      const evt = initialize({ getSettings: () => ({ okFilow: config }), isOffline: () => false, computerUsePlanner: {} });
      const start = () => ipcHandle.get("okfilow:cu:start")!(evt, "Choose Next", 17);
      const first = start();
      expect(observer.inspectTarget).toHaveBeenCalledTimes(1);
      expect(await start()).toMatchObject({ reason: "no_target_window" });
      unblock(target);
      expect(await first).toMatchObject({ reason: "stopped" });
      expect(windows).toHaveBeenCalledTimes(1);
      expect(observer.abort).toHaveBeenCalledTimes(2); // supersede and the second turn's finish
      config.computerUseDriver = "agent-desktop";
      expect(await start()).toMatchObject({ reason: "no_target_window" });
      expect(agent).toHaveBeenCalledTimes(1);
      expect(headless.finishTurn).toHaveBeenCalledOnce();
      expect(await start()).toEqual({ ok: false, reason: "driver_integrity" });
      expect(observer.inspectTarget).toHaveBeenCalledTimes(2);
    } finally { unblock(target); loader._load = load; }

  });
});


describe("idle recognizer preload IPC", () => {
  it.each(["ready", "disabled", "busy", "held", "take", "missing", "low QA RAM"])("checks %s at dispatch", async scenario => {
    vi.stubEnv("FILOW_QA_HARDWARE", scenario === "low QA RAM" ? "ramGb=4,cores=2,gpu=none" : "");
    const memory = vi.spyOn(os, "totalmem").mockReturnValue(8 * 1024 ** 3);
    const free = vi.spyOn(os, "freemem").mockReturnValue(2 * 1024 ** 3);
    const start = vi.fn();
    const config = { enabled: true };
    try {
      const evt = initialize({
        getSettings: () => ({ okFilow: config }),
        takeRunning: () => scenario === "take",
        sttLocal: { modelReady: () => scenario !== "missing", SttSession: class { start = start; } },
      });
      config.enabled = scenario !== "disabled";
      if (scenario === "busy") await ipcHandle.get("okfilow:setMode")!(evt, "thinking", {});
      if (scenario === "held") ipcOn.get("okfilow:press")!(evt);
      expect(await ipcHandle.get("okfilow:stt:warm")!(evt)).toBe(scenario === "ready");
      expect(start.mock.calls).toEqual(scenario === "ready" ? [["auto"]] : []);
    } finally { free.mockRestore(); memory.mockRestore(); vi.unstubAllEnvs(); }
  });

  const gib = 1024 ** 3;
  it.each([
    ["7.99 GiB installed", 7.99 * gib, 3 * gib, true],
    ["both limits inclusive", 6 * gib, 2 * gib, true],
    ["one byte below total limit", 6 * gib - 1, 3 * gib, false],
    ["one byte below free limit", 8 * gib, 2 * gib - 1, false],
  ] as const)("checks memory at preload time: %s", async (_, total, available, allowed) => {
    const start = vi.fn();
    const evt = initialize({ sttLocal: { modelReady: () => true, SttSession: class { start = start; } } });
    const memory = vi.spyOn(os, "totalmem").mockReturnValue(total);
    const free = vi.spyOn(os, "freemem").mockReturnValue(available);
    try {
      expect(await ipcHandle.get("okfilow:stt:warm")!(evt)).toBe(allowed);
      expect(start).toHaveBeenCalledTimes(Number(allowed));
    } finally { free.mockRestore(); memory.mockRestore(); }
  });
});


// Password fields (okfilow-mask.js): blacked out of the picture itself, before resize and JPEG, on every
// route; on the cloud route a picture whose focused password field cannot be masked is not sent at all.
describe("password fields in OK Filow's pictures", () => {
  /** A picture with real pixels (4 bytes each, alpha last); its "JPEG" is a header and the pixels. */
  const pixelImage = (w: number, h: number, px: Buffer): Record<string, unknown> => ({
    getSize: () => ({ width: w, height: h }),
    toBitmap: () => px,
    isEmpty: () => false,
    crop: () => pixelImage(w, h, px),
    resize: ({ width }: { width: number }) => {
      const height = Math.round((h * width) / w);
      const out = Buffer.alloc(width * height * 4);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const from = (Math.floor((y * h) / height) * w + Math.floor((x * w) / width)) * 4;
        px.copy(out, (y * width + x) * 4, from, from + 4);
      }
      return pixelImage(width, height, out);
    },
    toJPEG: () => Buffer.concat([Buffer.from(`px${w}x${h};`), px]),
  });
  const white = () => pixelImage(1920, 1080, Buffer.alloc(1920 * 1080 * 4, 255));
  /** The pixel at (x, y) of the screen (1920 x 1080), read in the picture that was sent. */
  const pixelAt = (image: string, x: number, y: number) => {
    const raw = Buffer.from(image.replace(/^data:image\/jpeg;base64,/, ""), "base64");
    const head = /^px(\d+)x(\d+);/.exec(raw.toString("latin1", 0, 24))!;
    const [w, h] = [Number(head[1]), Number(head[2])];
    const i = head[0].length + (Math.floor((y * h) / 1080) * w + Math.floor((x * w) / 1920)) * 4;
    return [...raw.subarray(i, i + 4)];
  };
  const BLACK = [0, 0, 0, 255], WHITE = [255, 255, 255, 255];
  /** A password box at 100,100 (200 x 40) with a real-looking name, and a button. */
  const rows = [["hunter2", "Edit", 100, 100, 200, 40, 1], ["OK", "Button", 600, 600, 80, 30]];

  async function shoot(provider: string, scan: unknown, preview = false, o: { reader?: unknown; thumbnail?: unknown; bitmap?: (px: Buffer, s: { width: number; height: number }) => unknown; foreground?: () => unknown; beforeCapture?: () => void; after?: (evt: unknown, shot: Shot) => Promise<void> } = {}) {
    const load = loader._load;
    loader._load = function (request, ...rest) {
      if (request === "./ink/controller") return { createInk: () => ({ snapshot: async () => [],
        withoutLayer: (capture: () => unknown) => capture(), active: () => false, menu: () => [] }) };
      return load.call(this, request, ...rest);
    };
    vi.stubEnv("FILOW_OKF_QA_SCREEN", "");
    const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
    Object.defineProperty(process, "platform", { value: "win32" });
    const screenFake = fakeElectron.screen as Record<string, unknown>;
    const imageFake = fakeElectron.nativeImage as Record<string, unknown>;
    screenFake.dipToScreenRect = (_w: unknown, b: unknown) => b;
    imageFake.createFromBitmap = o.bitmap ?? ((px: Buffer, s: { width: number; height: number }) => pixelImage(s.width, s.height, Buffer.from(px)));
    const sources = vi.spyOn(fakeElectron.desktopCapturer, "getSources").mockResolvedValue([{ display_id: "1", thumbnail: o.thumbnail ?? white() }] as never[]);
    settings.okFilow.provider = provider;
    const reader = o.reader !== undefined ? o.reader : { start: () => true, stop() {}, priority: async () => 0, scan: vi.fn(async () => scan) };
    try {
      const evt = initialize({ elementReader: reader, ...(o.foreground ? { foreground: o.foreground } : {}) });
      o.beforeCapture?.();
      const before = lines.length;
      const shot = await ipcHandle.get("okfilow:capture")!(evt, { images: true, ...(preview ? { preview: true } : {}) }) as Shot & { held?: string };
      await o.after?.(evt, shot);
      return { shot, log: lines.slice(before), reader: reader as { scan: ReturnType<typeof vi.fn> } };
    } finally {
      settings.okFilow.provider = "local";
      sources.mockRestore();
      delete screenFake.dipToScreenRect;
      delete imageFake.createFromBitmap;
      Object.defineProperty(process, "platform", platform);
      loader._load = load;
      vi.unstubAllEnvs();
      event = initialize();
    }
  }

  /** The helper's password search: every field found at any depth; held when a window's search did not end well. */
  const search = (rects: number[][], held = "", front = "ok") => ({ rects: rects.map(([x, y, width, height]) => ({ x, y, width, height })), front, held });
  const ok = (more: object = {}) => ({ elements: rows, ms: 5, partial: false, passwords: search([]), ...more });

  it.each(["local", "cloud", "freellm"])("blacks out every password field before the %s picture is resized and encoded", async (provider) => {
    const { shot, log } = await shoot(provider, ok());
    expect(shot.images).toHaveLength(1);
    expect(shot.held).toBeUndefined();
    for (const [x, y] of [[200, 120], [110, 105], [290, 135]]) expect(pixelAt(shot.images[0], x, y)).toEqual(BLACK);
    for (const [x, y] of [[640, 615], [80, 120], [200, 160], [320, 120]]) expect(pixelAt(shot.images[0], x, y)).toEqual(WHITE);
    // the model gets the field by a neutral name only
    expect((shot.elements as Array<{ name: string }>).map((e) => e.name)).toEqual(["password field", "OK"]);
    expect(JSON.stringify(shot)).not.toContain("hunter2");
    expect(log).toContain("okfilow: password field(s) blacked out: 1");
  });

  it("blacks out a field deeper than the walk reaches (found by the password search only), also in the early picture", async () => {
    // a login page in a browser: the walk names the button, the field sits too deep for it
    const scan = ok({ elements: [["OK", "Button", 600, 600, 80, 30]], passwords: search([[800, 500, 300, 50]]) });
    for (const preview of [false, true]) {
      const { shot, reader } = await shoot("cloud", scan, preview);
      expect(reader.scan).toHaveBeenCalledTimes(1);
      expect(shot.held).toBeUndefined();
      expect(pixelAt(shot.images[0], 950, 525)).toEqual(BLACK);
      expect(pixelAt(shot.images[0], 950, 600)).toEqual(WHITE);
    }
  });

  const held = (log: string[], why: string) => expect(log.filter((l) => l === `okfilow: picture held: password field (${why})`)).toHaveLength(1);
  const expectHeld = (shot: Shot & { held?: string }) => {
    expect(shot.images).toEqual([]);
    expect(shot.held).toBe("password");
    expect(shot.elements).toEqual([]);
    expect(shot.screens).toEqual([{ index: 1, width: 1920, height: 1080, cursor: true }]);
  };
  const reader = (scan: (o: { onMiss?: (w: string) => void }) => Promise<unknown>) => ({ start: () => true, stop() {}, priority: async () => 0, scan: vi.fn((_r: unknown, o: { onMiss?: (w: string) => void }) => scan(o)) });

  it.each([
    ["timeout", ok({ passwords: search([[100, 100, 200, 40]], "timeout", "timeout") })],
    ["failed", ok({ passwords: search([], "failed", "ok") })],
    ["search unknown", { elements: rows, ms: 5, partial: false }],
  ])("on the cloud route sends no picture when a window's password search did not end well (%s)", async (why, scan) => {
    for (const provider of ["cloud", "freellm"]) {
      const { shot, log } = await shoot(provider, scan);
      expectHeld(shot);
      held(log, why);
    }
  });

  it.each([
    ["timeout", reader(async (o) => { o.onMiss?.("timeout"); return null; })],
    ["failed", reader(async () => { throw new Error("helper broke"); })],
    ["missing", null],
  ])("on the cloud route sends no picture when there is no scan (%s)", async (why, r) => {
    const { shot, log } = await shoot("cloud", null, false, { reader: r });
    expectHeld(shot);
    held(log, why);
  });

  it("asks the helper to search the window that was in front first, and the panel taking the focus changes neither that nor the hold", async () => {
    let front: unknown = { hwnd: 4242, own: false };
    const scan = ok({ passwords: search([], "timeout", "timeout") });
    // the panel opens (the user's window is still in front), then takes the focus before the picture
    const { shot, log, reader } = await shoot("cloud", scan, false, { foreground: () => front, beforeCapture: () => { front = { hwnd: 999, own: true }; } });
    expect(reader.scan.mock.calls[0][1]).toMatchObject({ front: "4242" });
    expectHeld(shot);
    held(log, "timeout");
    // the search ended well: nothing held, whatever has the focus
    const fine = await shoot("cloud", ok(), false, { foreground: () => ({ hwnd: 999, own: true }) });
    expect(fine.shot.images).toHaveLength(1);
    expect(fine.reader.scan.mock.calls[0][1]).toMatchObject({ front: "" });
  });

  it("on the local route keeps the picture, with what is known blacked out, and tells the panel why it may not leave", async () => {
    const { shot, log } = await shoot("local", ok({ passwords: search([[100, 100, 200, 40]], "timeout", "ok") }));
    expect(shot.held).toBeUndefined();
    expect(shot.images).toHaveLength(1);
    expect(pixelAt(shot.images[0], 200, 120)).toEqual(BLACK);
    expect((shot as { holdIfLeaves?: string }).holdIfLeaves).toBe("timeout");
    expect(log.filter((l) => /picture held/.test(l))).toEqual([]);
    const timeout = await shoot("local", null, false, { reader: reader(async (o) => { o.onMiss?.("timeout"); return null; }) });
    expect(timeout.shot.images).toHaveLength(1);
    expect((timeout.shot as { holdIfLeaves?: string }).holdIfLeaves).toBe("timeout");
    const safe = await shoot("local", ok());
    expect((safe.shot as { holdIfLeaves?: string }).holdIfLeaves).toBeUndefined();
  });

  it.each(["local", "cloud"])("never keeps a picture whose pixels cannot be blacked out (%s)", async (provider) => {
    const short = { ...white(), toBitmap: () => Buffer.alloc(16) };
    for (const o of [{ thumbnail: short }, { bitmap: () => ({ isEmpty: () => true }) }, { bitmap: () => { throw new Error("no memory"); } }]) {
      const { shot, log } = await shoot(provider, ok(), false, o);
      expectHeld(shot);
      held(log, "unreadable");
    }
    // the early picture too
    const early = await shoot(provider, ok(), true, { thumbnail: short });
    expect(early.shot.images).toEqual([]);
  });

  it("sends the picture when every password search ended well, even when the general walk ran out of time", async () => {
    const { shot } = await shoot("cloud", { elements: [], ms: 0, partial: true, failed: true, passwords: search([[100, 100, 200, 40]]) });
    expect(shot.images).toHaveLength(1);
    expect(shot.held).toBeUndefined();
    expect(pixelAt(shot.images[0], 200, 120)).toEqual(BLACK);
  });

  it("blacks out the whole window of a program run as administrator and does not hold the picture for it", async () => {
    // the helper's answer for a window it cannot read (Task Manager): all of its rectangle, nothing held
    const passwords = { ...search([]), covered: [{ x: 1000, y: 200, width: 600, height: 500 }] };
    for (const provider of ["cloud", "local"]) {
      const { shot, log } = await shoot(provider, ok({ passwords }));
      expect(shot.held).toBeUndefined();
      expect((shot as { holdIfLeaves?: string }).holdIfLeaves).toBeUndefined();
      expect(shot.images).toHaveLength(1);
      for (const [x, y] of [[1010, 210], [1300, 450], [1590, 690]]) expect(pixelAt(shot.images[0], x, y)).toEqual(BLACK);
      for (const [x, y] of [[980, 450], [1300, 180], [1620, 450], [1300, 720]]) expect(pixelAt(shot.images[0], x, y)).toEqual(WHITE);
      expect(log.filter((l) => /picture held/.test(l))).toEqual([]);
    }
  });

  it("never saves with the answer a picture whose password search did not end well, and says why", async () => {
    const dir = path.join(tmp, "answers-x24");
    settings.okFilow.answerLog = true;
    settings.okFilow.answerDir = dir;
    try {
      // one okfilow: a picture whose search timed out, then one whose search ended well; both go to the answer log
      const scans = [ok({ passwords: search([[100, 100, 200, 40]], "timeout", "ok") }), ok({ elements: [] })];
      // the panel redraws each picture (burnStrokes) before the answer log: the bytes change, the id stays
      const burned = (what: string) => `data:image/jpeg;base64,${Buffer.from(`burned ${what}`).toString("base64")}`;
      let saved = "", before = 0, ids: string[] = [];
      const { shot } = await shoot("local", null, false, {
        reader: { start: () => true, stop() {}, priority: async () => 0, scan: vi.fn(async () => scans.shift()) },
        after: async (evt, first) => {
          const good = (await ipcHandle.get("okfilow:capture")!(evt, { images: true })) as Shot;
          ids = [first.pictureIds?.[0] ?? "", good.pictureIds?.[0] ?? ""];
          before = lines.length;
          saved = await ipcHandle.get("okfilow:answerLog")!(evt, {
            question: "q", raw: "r",
            images: [burned("unsafe"), burned("good"), burned("forged"), burned("no id")],
            pictureIds: [ids[0], ids[1], "made-up-id"],
          }) as string;
        },
      });
      expect(shot.images).toHaveLength(1);
      expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/);
      expect(ids[1]).toMatch(/^[0-9a-f-]{36}$/);
      expect(ids[0]).not.toBe(ids[1]);
      expect(fs.readdirSync(saved).filter((n) => n.endsWith(".jpg"))).toEqual(["screen1.jpg"]);
      expect(fs.readFileSync(path.join(saved, "screen1.jpg")).toString()).toBe("burned good");
      expect(lines.slice(before)).toEqual(expect.arrayContaining([
        "okfilow: picture not saved: password field (timeout)",
        "okfilow: picture not saved: password field (unknown)",
      ]));
      expect(lines.slice(before).filter((l) => l.includes("(unknown)"))).toHaveLength(2);
    } finally {
      delete settings.okFilow.answerLog;
      delete settings.okFilow.answerDir;
    }
  });
});

describe("okfilow:copyAnswer: the answer's Copy buttons", () => {
  it("copies only for Filow's own pages, only real text, and never logs it", async () => {
    const copied: string[] = [];
    const own = initialize({ copyText: (t: string) => { copied.push(t); return true; } });
    try {
      const copy = ipcHandle.get("okfilow:copyAnswer")!;
      const before = lines.length;
      expect(await copy(own, "Open Settings, then Display.")).toBe(true);
      expect(copied).toEqual(["Open Settings, then Display."]);
      // a page that is not Filow's, an empty or huge text, a non-string: refused, nothing copied
      expect(await copy({ sender: own.sender, senderFrame: { url: "https://example.com/" } }, "x")).toBe(false);
      expect(await copy(own, "   ")).toBe(false);
      expect(await copy(own, "a".repeat(20001))).toBe(false);
      expect(await copy(own, { text: "x" })).toBe(false);
      expect(copied).toHaveLength(1);
      expect(lines.slice(before).join("\n")).not.toContain("Open Settings");
    } finally {
      initialize();
    }
  });
  it("without a clipboard in the shell, or when it wrote nothing (input off), says no", async () => {
    let own = initialize();
    expect(await ipcHandle.get("okfilow:copyAnswer")!(own, "text")).toBe(false);
    own = initialize({ copyText: () => false });
    try {
      expect(await ipcHandle.get("okfilow:copyAnswer")!(own, "text")).toBe(false);
    } finally {
      initialize();
    }
  });
});
