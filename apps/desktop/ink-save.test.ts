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
    snapshot, sources, nativeImage:{createFromDataURL:vi.fn()}, pictures:vi.fn() })).resolves.toBe("saveOff");
  expect(snapshot).toHaveBeenCalledTimes(changed ? 1 : 0);
  expect(sources).not.toHaveBeenCalled();
});

it("refuses a thumbnail with no display identity on a multi-monitor desktop", async () => {
  const sources = vi.fn().mockResolvedValue([{ display_id:"", thumbnail:{} }]);
  const pictures = vi.fn();
  await expect(savePicture({ display:{id:8,bounds:{width:10,height:20},scaleFactor:2},
    allowed:()=>true, onlyDisplay:()=>false, snapshot:async()=>"ink", sources,
    nativeImage:{createFromDataURL:vi.fn()}, pictures })).rejects.toThrow("Display unavailable");
  expect(sources).toHaveBeenCalledWith({width:20,height:40});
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

it.each(["error", "capture timeout", "paint timeout"])("restores picture windows on %s", async failure => {
  vi.useFakeTimers();
  const hung = new Promise(() => {});
  const executeJavaScript = vi.fn().mockResolvedValue(undefined);
  const win = { isVisible: () => true, isDestroyed: () => false, getOpacity: () => 0.7, setOpacity: vi.fn() };
  const capture = vi.fn(() => failure === "error" ? Promise.reject(Error("capture failed")) : hung);
  if (failure === "paint timeout") executeJavaScript.mockReturnValueOnce(hung);
  try {
    const attempt = withoutPictureWindows({ isDestroyed: () => false, executeJavaScript }, [win], capture);
    const rejected = expect(attempt).rejects.toThrow(failure === "error" ? "capture failed" : "timed out");
    await vi.advanceTimersByTimeAsync(5000);
    await rejected;
    expect(capture).toHaveBeenCalledTimes(failure === "paint timeout" ? 0 : 1);
    expect(executeJavaScript).toHaveBeenLastCalledWith(expect.stringContaining('classList.remove'));
    if (process.platform !== "linux") expect(win.setOpacity.mock.calls).toEqual([[0],[0.7]]);
  } finally { vi.useRealTimers(); }
});
