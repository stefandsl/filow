"use strict";
/** The thickest edge taken for a taskbar: an app docked to the side of the screen is content. */
const BAR = 100;
const { createHash } = require("node:crypto");

/**
 * What is on a picture outside the taskbar, as a digest: the clock and the microphone icon there change
 * while the user speaks. Two pixels inside each taskbar edge are left out too, since resizing blends them.
 */
function stillKey(img, { bounds, workArea }) {
  const { width, height } = img.getSize();
  const x = width / bounds.width, y = height / bounds.height;
  const work = workArea ?? bounds;
  const area = bounds.width - work.width > BAR || bounds.height - work.height > BAR ? bounds : work;
  const start = (at, from, scale) => (at > from ? Math.ceil((at - from) * scale) + 2 : 0);
  const end = (at, to, size, scale) => (at < to ? size - Math.ceil((to - at) * scale) - 2 : size);
  const left = start(area.x, bounds.x, x), top = start(area.y, bounds.y, y);
  const right = end(area.x + area.width, bounds.x + bounds.width, width, x);
  const bottom = end(area.y + area.height, bounds.y + bounds.height, height, y);
  const kept = right > left && bottom > top ? img.crop({ x: left, y: top, width: right - left, height: bottom - top }) : img;
  return createHash("sha256").update(kept.toBitmap()).digest("hex");
}

/**
 * A picture with nothing on it (BGRA, alpha left out). While the panel hides itself from screenshots,
 * Windows can return the whole screen black; a model that reads it answers about a black screen.
 */
function isBlack(img) {
  const px = img.toBitmap();
  for (let i = 0; i < px.length; i += 4) if (px[i] > 8 || px[i + 1] > 8 || px[i + 2] > 8) return false;
  return px.length > 0;
}

module.exports = { stillKey, isBlack };
