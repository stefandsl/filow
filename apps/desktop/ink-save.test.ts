import { mkdtemp, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { savePng, savePicture, withoutPictureWindows } from "./ink/save.js";
import { composeInk } from "./ink/picture.mjs";

it("reserves different local-time names for simultaneous saves and requires Pictures to exist", async () => {
  const temp = path.resolve("tmp");
  await mkdir(temp, { recursive: true });
  const dir = await mkdtemp(path.join(temp, "pictures-"));
  try {
    const now = new Date(2026, 11, 1, 13, 5, 6);
    await expect(savePng(path.join(dir, "missing"), Buffer.from("x"), now)).rejects.toThrow();
    await Promise.all(["a", "b"].map(s => savePng(dir, Buffer.from(s), now)));
    const folder = path.join(dir, "Filow");
    const names = await readdir(folder);
    expect(names.sort()).toEqual(["Filow-2026-12-01-130506-1.png", "Filow-2026-12-01-130506.png"]);
    expect((await Promise.all(names.map(n => readFile(path.join(folder, n), "utf8")))).sort()).toEqual(["a","b"]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it.each([false,true])("checks the screen permission before reading any screen pixels (changed=%s)", async changed => {
  const snapshot = vi.fn().mockResolvedValue("ink");
  const sources = vi.fn();
  const allowed = vi.fn().mockReturnValue(false);
  if (changed) allowed.mockReturnValueOnce(true);
  await expect(savePicture({ display:{bounds:{width:10,height:20},scaleFactor:1}, allowed,
    logLine:vi.fn(), snapshot, sources, nativeImage:{createFromDataURL:vi.fn()}, pictures:vi.fn() })).resolves.toBe("saveOff");
  expect(snapshot).toHaveBeenCalledTimes(changed ? 1 : 0);
  expect(sources).not.toHaveBeenCalled();
});

it("refuses a thumbnail with no display identity on a multi-monitor desktop", async () => {
  const sources = vi.fn().mockResolvedValue([{ display_id:"", thumbnail:{} }]);
  const pictures = vi.fn();
  await expect(savePicture({ display:{id:8,bounds:{width:10,height:20},scaleFactor:2},
    withWindows:(read:()=>unknown)=>read(), logLine:vi.fn(), allowed:()=>true, onlyDisplay:()=>false, snapshot:async()=>"ink", sources,
    nativeImage:{createFromDataURL:vi.fn()}, pictures })).rejects.toThrow("Display unavailable");
  expect(sources).toHaveBeenCalledWith({width:20,height:40}, undefined);
  expect(pictures).not.toHaveBeenCalled();
});

it("composites premultiplied ink over a protected screen at its original size", () => {
  const size = { width: 3, height: 1 };
  const img = (bytes: number[]) => ({ getSize: () => size, toBitmap: () => Buffer.from(bytes) });
  const screen = img(Array(12).fill(255));
  const ink = img([0,0,0,0, 0,0,255,255, 0,0,102,102]);
  const nativeImage = { createFromBitmap: vi.fn() };
  composeInk(screen, ink, size, nativeImage);
  expect(nativeImage.createFromBitmap).toHaveBeenCalledWith(Buffer.from([255,255,255,255, 0,0,255,255, 153,153,255,255]), size);
  expect(() => composeInk(screen, ink, { ...size, width: 4 }, nativeImage)).toThrow();
});

it("preserves the write error if closing and removing the partial PNG fail", async () => {
  const fs = createRequire(import.meta.url)("node:fs/promises");
  const full = Object.assign(Error("disk full"), { code: "ENOSPC" });
  const denied = Object.assign(Error("access denied"), { code: "EPERM" });
  const close = vi.fn().mockRejectedValue(denied);
  vi.spyOn(fs, "mkdir").mockResolvedValue(undefined);
  vi.spyOn(fs, "open").mockResolvedValue({ writeFile: vi.fn().mockRejectedValue(full), close });
  const unlink = vi.spyOn(fs, "unlink").mockRejectedValue(denied);
  try {
    await expect(savePng(path.resolve("tmp"), Buffer.from("x"))).rejects.toBe(full);
    expect(close).toHaveBeenCalledOnce();
    expect(unlink).toHaveBeenCalledOnce();
  } finally { vi.restoreAllMocks(); }
});

const display = { id: 8, bounds: { x: -40, y: 80, width: 100, height: 80 }, scaleFactor: 1.5 };
const rect = { x: 20, y: 30, width: 50, height: 40 };

function windowFixture() {
  const contents = { executeJavaScript: vi.fn().mockResolvedValue(rect) };
  const win = { webContents: contents, isVisible: () => true, isDestroyed: vi.fn(() => false),
    getOpacity: () => 0.7, setOpacity: vi.fn() };
  return { inkWindow: win, windows: [], setCapturing: vi.fn(), display };
}

it.each([
  { painted: 0, colour: [50,38,34], stale: 0 },
  { painted: 1, colour: [49,36,33], stale: 1 },
  { painted: 3, colour: [52,40,36], stale: 3 },
  { painted: Infinity, colour: [50,38,34], stale: Infinity },
  { painted: Infinity, colour: [80,38,34], stale: 0 },
])("checks $colour across $painted painted frames and logs one verdict", async ({ painted, colour, stale }) => {
  const fixture = windowFixture();
  const size = { width: 150, height: 120 };
  const bytes = Buffer.alloc(150*120*4, 255);
  const old = Buffer.from(bytes);
  // A scaled toolbar on the chosen monitor. Only the upper and left padding match.
  for (let y=45; y<105; y++) for (let x=30; x<105; x++) {
    if (x<38 || y<53) old.set([...colour,255], (y*150+x)*4);
  }
  const image = (bitmap:Buffer) => ({ isEmpty:()=>false, getSize:()=>size, toBitmap:()=>Buffer.from(bitmap) });
  const clean = image(bytes);
  let count = 0;
  const sources = async () => [{display_id:"8", thumbnail: ++count <= painted ? image(old) : clean}];
  const logLine = vi.fn();
  const fs = createRequire(import.meta.url)("node:fs/promises");
  const file = { writeFile: vi.fn(), close: vi.fn() };
  vi.spyOn(fs,"mkdir").mockResolvedValue(undefined);
  vi.spyOn(fs,"open").mockResolvedValue(file);
  try {
    const result = savePicture({ display, sources, snapshot:async()=>"ink", allowed:()=>true, pictures:()=>"pictures",
      nativeImage:{createFromDataURL:()=>clean, createFromBitmap:()=>({toPNG:()=>Buffer.from("png")})}, logLine,
      withWindows:(capture:()=>unknown, stats:object)=>withoutPictureWindows(fixture,capture,stats) });
    if (stale === Infinity) await expect(result).rejects.toMatchObject({code:"ETOOLBAR"});
    else await expect(result).resolves.toBe("saved");
    expect(count).toBe(Math.min(4,stale+1));
    expect(file.writeFile).toHaveBeenCalledTimes(stale === Infinity ? 0 : 1);
    expect(logLine).toHaveBeenCalledTimes(1);
    expect(logLine.mock.calls[0][0]).toMatch(new RegExp(`^ink: save tries=${count} totalMs=\\d+ toolbarAbsent=${stale !== Infinity}$`));
    expect(fixture.setCapturing.mock.calls).toEqual([[true],[false]]);
    expect(fixture.inkWindow.webContents.executeJavaScript).toHaveBeenLastCalledWith(expect.stringContaining("classList.remove"));
    if (process.platform !== "linux") expect(fixture.inkWindow.setOpacity.mock.calls).toEqual([[0],[0.7]]);
  } finally { vi.restoreAllMocks(); }
});

it.each(["error", "capture timeout", "paint timeout", "display removed"])("restores surviving windows on %s", async failure => {
  vi.useFakeTimers();
  const fixture = windowFixture();
  const other = { ...fixture.inkWindow, setOpacity: vi.fn(), isDestroyed: () => false };
  const hung = new Promise(() => {});
  if (failure === "paint timeout") fixture.inkWindow.webContents.executeJavaScript.mockReturnValueOnce(hung);
  const capture = vi.fn(async () => {
    if (failure === "error") throw Error("capture failed");
    if (failure === "display removed") { fixture.inkWindow.isDestroyed.mockReturnValue(true); return {}; }
    return hung;
  });
  try {
    const attempt = withoutPictureWindows({...fixture, windows:[other]}, capture, {tries:0});
    const rejected = expect(attempt).rejects.toThrow(failure === "error" ? "capture failed" :
      failure === "display removed" ? "display changed" : "timed out");
    await vi.advanceTimersByTimeAsync(4750);
    await rejected;
    expect(capture).toHaveBeenCalledTimes(failure === "paint timeout" ? 0 : 1);
    expect(fixture.setCapturing.mock.calls).toEqual(failure === "paint timeout" ? [[false]] : [[true],[false]]);
    if (process.platform !== "linux") expect(other.setOpacity.mock.calls).toEqual(failure === "paint timeout" ? [] : [[0],[0.7]]);
  } finally { vi.useRealTimers(); }
});

it.each(["slow frames", "retry timeout", "permission revoked"])("preserves the save result during %s and a stalled cleanup", async scenario => {
  vi.useFakeTimers();
  const fixture = windowFixture();
  const hung = new Promise(() => {});
  fixture.inkWindow.webContents.executeJavaScript.mockResolvedValueOnce(rect).mockReturnValueOnce(hung);
  const denied = Object.assign(Error("Screen access off"), {code:"ECAPTUREOFF"});
  const frame = { getSize: () => display.bounds, toBitmap: () => Buffer.alloc(100*80*4, Buffer.from([50,38,34,255])) };
  const capture = vi.fn(async () => {
    if (scenario === "permission revoked") throw denied;
    if (scenario === "retry timeout" && capture.mock.calls.length > 1) return hung;
    await new Promise(resolve => setTimeout(resolve, 800));
    return frame;
  });
  try {
    const result = withoutPictureWindows(fixture, capture, {tries:0});
    const rejected = expect(result).rejects.toMatchObject({code: scenario === "permission revoked" ? "ECAPTUREOFF" : "ETOOLBAR"});
    await vi.advanceTimersByTimeAsync(4750);
    await rejected;
    expect(capture).toHaveBeenCalledTimes(scenario === "slow frames" ? 4 : scenario === "retry timeout" ? 2 : 1);
    expect(fixture.setCapturing.mock.calls).toEqual([[true],[false]]);
  } finally { vi.useRealTimers(); }
});


it("blacks out password fields before the picture is saved to Pictures, and saves nothing when it cannot", async () => {
  const { maskPicture } = createRequire(import.meta.url)("./okfilow-mask.js") as { maskPicture(img: unknown, scan: unknown, display: unknown, nativeImage: unknown): { img: unknown } };
  const size = { width: 40, height: 10 };
  const img = (px: Buffer) => ({ getSize: () => size, toBitmap: () => px, isEmpty: () => false, toPNG: () => px });
  const nativeImage = { createFromDataURL: () => img(Buffer.alloc(40 * 10 * 4)), createFromBitmap: (px: Buffer) => img(Buffer.from(px)) };
  const sources = async () => [{ display_id: "1", thumbnail: img(Buffer.alloc(40 * 10 * 4, 255)) }];
  const scan = { elements: [["password field", "Edit", 2, 2, 4, 4, 1]], focus: { password: false } };
  const display = { id: 1, bounds: { x: 0, y: 0, width: 40, height: 10 }, scaleFactor: 1 };
  const started: unknown[] = [];
  const temp = path.resolve("tmp");
  await mkdir(temp, { recursive: true });
  const dir = await mkdtemp(path.join(temp, "pictures-"));
  const save = (secure: (d: unknown) => (shot: unknown) => Promise<unknown>) => savePicture({ display, withWindows: (read: () => unknown) => read(), logLine: vi.fn(), allowed: () => true,
    onlyDisplay: () => true, snapshot: async () => "ink", sources, nativeImage, pictures: () => dir, secure });
  try {
    await expect(save((d) => { started.push(d); return async (shot) => maskPicture(shot, scan, display.bounds, nativeImage).img; })).resolves.toBe("saved");
    expect(started).toEqual([display]);
    const [name] = await readdir(path.join(dir, "Filow"));
    const saved = await readFile(path.join(dir, "Filow", name));
    const at = (x: number, y: number) => [...saved.subarray((y * 40 + x) * 4, (y * 40 + x) * 4 + 4)];
    expect(at(4, 4)).toEqual([0, 0, 0, 255]);
    expect(at(30, 5)).toEqual([255, 255, 255, 255]);
    await expect(save(() => async () => null)).rejects.toThrow("Password field not blacked out");
    expect(await readdir(path.join(dir, "Filow"))).toEqual([name]);
    // the shell passes it
    const main = (await readFile(new URL("./okfilow.js", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
    expect(main).toMatch(/savePicture: \(display, inkWindow, setCapturing\) => savePicture\(\{[\s\S]*?secure: \(d\) => \{[\s\S]*?const masked = maskForSave\(img, p, p\.rects\[0\] \?\? null, nativeImage\);\s*if \(masked\.why\) logLine\(`ink: picture not saved: password field \(\$\{masked\.why\}\)`\);[\s\S]*?return masked\.img;/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});