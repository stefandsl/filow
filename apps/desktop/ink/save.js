"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");

async function savePng(pictures, bytes, now = new Date()) {
  const folder = path.join(pictures, "Filow");
  try { await fs.mkdir(folder); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  const pad = n => String(n).padStart(2, "0");
  const day = [now.getFullYear(), pad(now.getMonth()+1), pad(now.getDate())].join("-");
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad).join("");
  for (let index = 0; ; index++) {
    const name = `Filow-${day}-${time}${index ? "-" + index : ""}.png`;
    const target = path.join(folder, name);
    let file;
    try { file = await fs.open(target, "wx"); }
    catch (error) { if (error.code === "EEXIST") continue; throw error; }
    try {
      try { await file.writeFile(bytes); }
      catch (writeError) {
        await file.close().catch(() => {});
        throw writeError;
      }
      await file.close();
    } catch (error) {
      await fs.unlink(target).catch(() => {});
      throw error;
    }
    return name;
  }
}

async function bounded(operation, milliseconds) {
  let timer;
  try {
    return await Promise.race([operation, new Promise((_, reject) => {
      timer = setTimeout(() => reject(captureTimeout()), milliseconds);
    })]);
  } finally { clearTimeout(timer); }
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const captureTimeout = () => Object.assign(Error("Picture capture timed out"), { code: "ETIMEDOUT" });
const toolbarError = () => Object.assign(Error("Toolbar still visible"), { code: "ETOOLBAR" });

function toolbarVisible(thumbnail, rect, display) {
  const { width, height } = thumbnail.getSize();
  const bitmap = thumbnail.toBitmap();
  if (bitmap.length !== width * height * 4 || !(rect.width > 0 && rect.height > 0)) throw Error("Invalid toolbar frame");
  // Sample the five-pixel top and left padding, away from rounded corners and scrollbars.
  let matches = 0;
  for (const fraction of [0.2, 0.35, 0.5, 0.65, 0.8]) {
    for (const [dx, dy] of [[fraction * rect.width, 3], [3, fraction * rect.height]]) {
      const x = Math.floor((rect.x + dx) * width / display.bounds.width);
      const y = Math.floor((rect.y + dy) * height / display.bounds.height);
      if (!(x >= 0 && x < width && y >= 0 && y < height)) throw Error("Toolbar outside display");
      const offset = (y * width + x) * 4;
      if (Math.abs(bitmap[offset] - 0x32) <= 8 && Math.abs(bitmap[offset+1] - 0x26) <= 8 &&
          Math.abs(bitmap[offset+2] - 0x22) <= 8) matches++;
    }
  }
  return matches > 5;
}

async function withoutPictureWindows({ inkWindow, windows, setCapturing, display }, capture, stats) {
  const dimmed = new Map();
  const contents = inkWindow.webContents;
  // Four 800 ms captures, 850 ms of waits and 450 ms for preparation and checks.
  const deadline = Date.now() + 4500;
  let sawToolbar = false;
  let captureFailed = false;
  function remaining() {
    const ms = deadline - Date.now();
    if (ms <= 0) throw captureTimeout();
    return ms;
  }
  async function restoreToolbar() {
    try {
      if (!inkWindow.isDestroyed()) await bounded(contents.executeJavaScript(
        'document.documentElement.classList.remove("saving-picture")'), 250);
    } catch (cleanupError) {
      if (!captureFailed) throw cleanupError;
    }
  }
  try {
    const rect = await bounded(contents.executeJavaScript(`window.prepareInkPicture(${deadline})`), remaining());
    setCapturing(true);
    if (process.platform !== "linux") for (const win of new Set([inkWindow, ...windows])) {
      if (!win || win.isDestroyed() || !win.isVisible()) continue;
      dimmed.set(win, win.getOpacity());
      win.setOpacity(0);
    }
    for (let attempt = 0; attempt < 4; attempt++) {
      await bounded(delay(attempt ? 250 : 100), remaining());
      const budget = remaining();
      if (inkWindow.isDestroyed()) throw Error("Drawing display changed");
      stats.tries++;
      const thumbnail = await bounded(capture(budget), budget);
      if (inkWindow.isDestroyed()) throw Error("Drawing display changed");
      remaining();
      if (!toolbarVisible(thumbnail, rect, display)) {
        stats.absent = true;
        return thumbnail;
      }
      sawToolbar = true;
    }
    throw toolbarError();
  } catch (error) {
    captureFailed = true;
    if (sawToolbar && error.code === "ETIMEDOUT") throw toolbarError();
    throw error;
  } finally {
    try {
      await restoreToolbar();
    } finally {
      try {
        for (const [win, opacity] of dimmed) if (!win.isDestroyed()) win.setOpacity(opacity);
      } finally { setCapturing(false); }
    }
  }
}

/**
 * `secure(display)`: starts reading the screen's password fields at once and gives a function that returns
 * the picture with them blacked out, or null when that cannot be done (okfilow-mask.js); nothing is saved then.
 */
async function savePicture({ display, snapshot, allowed, sources, onlyDisplay, withWindows, nativeImage, pictures, logLine, secure }) {
  const stats = { tries: 0, absent: false };
  const started = Date.now();
  try {
    if (!allowed()) return "saveOff";
    const mask = secure ? secure(display) : null;
    const size = { width: Math.round(display.bounds.width * display.scaleFactor),
      height: Math.round(display.bounds.height * display.scaleFactor) };
    const overlay = nativeImage.createFromDataURL(await bounded(snapshot(), 1500));
    if (!allowed()) return "saveOff";
    const screen = await withWindows(async budget => {
      if (!allowed()) throw Object.assign(Error("Screen access off"), { code: "ECAPTUREOFF" });
      const screens = await sources(size, budget);
      const source = screens.find(s => String(s.display_id) === String(display.id))
        ?? (screens.length === 1 && onlyDisplay() && !screens[0].display_id ? screens[0] : null);
      if (!source || source.thumbnail.isEmpty()) throw Error("Display unavailable");
      return source.thumbnail;
    }, stats);
    if (!allowed()) return "saveOff";
    const shown = mask ? await mask(screen) : screen;
    if (!shown) throw Error("Password field not blacked out");
    const { composeInk } = await import("./picture.mjs");
    const { image, black } = composeInk(shown, overlay, size, nativeImage);
    const png = image.toPNG();
    if (!png.length) throw Error("PNG unavailable");
    await savePng(pictures(), png);
    return black ? "savedBlack" : "saved";
  } finally {
    logLine(`ink: save tries=${stats.tries} totalMs=${Date.now()-started} toolbarAbsent=${stats.absent}`);
  }
}
module.exports = { bounded, savePng, savePicture, withoutPictureWindows };
