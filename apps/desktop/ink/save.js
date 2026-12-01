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
      timer = setTimeout(() => reject(Error("Picture capture timed out")), milliseconds);
    })]);
  } finally { clearTimeout(timer); }
}

async function withoutPictureWindows(inkContents, windows, capture) {
  const dimmed = new Map();
  try {
    // Native opacity also hides the background of an opaque panel without moving keyboard focus.
    if (process.platform !== "linux") for (const win of windows) {
      if (!win || win.isDestroyed() || !win.isVisible()) continue;
      dimmed.set(win, win.getOpacity());
      win.setOpacity(0);
    }
    await bounded(inkContents.executeJavaScript("window.prepareInkPicture()"), 1500);
    const screens = await bounded(capture(), 5000);
    if (inkContents.isDestroyed()) throw Error("Drawing display changed");
    return screens;
  } finally {
    try {
      if (!inkContents.isDestroyed()) await bounded(inkContents.executeJavaScript(
        'document.documentElement.classList.remove("saving-picture")'), 1500);
    } finally {
      for (const [win, opacity] of dimmed) if (!win.isDestroyed()) win.setOpacity(opacity);
    }
  }
}

async function savePicture({ display, snapshot, allowed, sources, onlyDisplay, nativeImage, pictures }) {
  if (!allowed()) return "saveOff";
  const size = { width: Math.round(display.bounds.width * display.scaleFactor),
    height: Math.round(display.bounds.height * display.scaleFactor) };
  const overlay = nativeImage.createFromDataURL(await bounded(snapshot(), 1500));
  if (!allowed()) return "saveOff";
  const screens = await sources(size);
  const source = screens.find(s => String(s.display_id) === String(display.id))
    ?? (screens.length === 1 && onlyDisplay() && !screens[0].display_id ? screens[0] : null);
  if (!allowed()) return "saveOff";
  if (!source || source.thumbnail.isEmpty()) throw Error("Display unavailable");
  const { composeInk } = await import("./picture.mjs");
  const { image, black } = composeInk(source.thumbnail, overlay, size, nativeImage);
  const png = image.toPNG();
  if (!png.length) throw Error("PNG unavailable");
  await savePng(pictures(), png);
  return black ? "savedBlack" : "saved";
}
module.exports = { savePng, savePicture, withoutPictureWindows };
