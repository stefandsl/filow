import { segments } from "./model.mjs";

// Choose a landing in screen DIPs, independent of the model and thumbnail size.
export function markAnchor(stroke, bounds) {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const {x, y} of stroke.points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const tip = stroke.points.at(-1), start = stroke.points[0];
  const closed = stroke.points.length > 2
    && Math.hypot(tip.x - start.x, tip.y - start.y) < Math.hypot(right - left, bottom - top) / 4;
  let x = (left + right) / 2, y = (top + bottom) / 2;
  if (stroke.tool === "arrow") { x = tip.x; y = tip.y; }
  else if (stroke.tool !== "rect" && closed) {
    // At mid-height, choose the widest interior span, also for concave outlines.
    const crossings = [];
    let a = tip;
    for (const b of stroke.points) {
      if ((a.y > y) !== (b.y > y)) crossings.push(a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y));
      a = b;
    }
    crossings.sort((a,b) => a-b);
    let widest = 0;
    for (let i = 1; i < crossings.length; i += 2) {
      const width = crossings[i] - crossings[i-1];
      if (width > widest) { widest = width; x = crossings[i-1] + width / 2; }
    }
  } else if (stroke.tool !== "rect" && right - left > 4 * (bottom - top + 1)) y = top - 8;
  return { x: Math.max(bounds.x, Math.min(bounds.x + bounds.width - 1, x)),
    y: Math.max(bounds.y, Math.min(bounds.y + bounds.height - 1, y)) };
}

// The thumbnail can already be downscaled independently of the monitor DPI.
export function picturePlan(strokes, display, size, allowCrop) {
  const bounds = display.bounds;
  const scaleX = size.width / bounds.width;
  const scaleY = size.height / bounds.height;
  const lines = [];
  let left = size.width, right = 0, top = size.height, bottom = 0;
  let count = 0;

  function project(point) {
    const x = Math.max(0, Math.min(size.width - 1, (point.x - bounds.x) * scaleX));
    const y = Math.max(0, Math.min(size.height - 1, (point.y - bounds.y) * scaleY));
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    return { x, y };
  }

  for (const stroke of strokes) {
    if (stroke.displayId !== display.id || stroke.tool === "laser" || !stroke.points.length) continue;
    count++;
    for (const [start, end] of segments(stroke)) lines.push([project(start), project(end)]);
  }
  if (!count) return null;

  const marginX = Math.max(size.width * 0.08, (right - left) * 0.25);
  const marginY = Math.max(size.height * 0.12, (bottom - top) * 0.25);
  // Include context beyond an arrow's tip in its direction of travel.
  for (const stroke of strokes) {
    if (stroke.displayId !== display.id || stroke.tool !== "arrow" || !stroke.points.length) continue;
    const tip = stroke.points.at(-1), start = stroke.points[0];
    const dx = (tip.x - start.x) * scaleX, dy = (tip.y - start.y) * scaleY;
    const length = Math.hypot(dx, dy) || 1;
    project({ x: tip.x + dx / length * marginX / scaleX, y: tip.y + dy / length * marginY / scaleY });
  }
  const x = Math.max(0, Math.floor(left - marginX));
  const y = Math.max(0, Math.floor(top - marginY));
  const width = Math.min(size.width, Math.ceil(right + marginX + 1)) - x;
  const height = Math.min(size.height, Math.ceil(bottom + marginY + 1)) - y;
  if (!allowCrop || width * height >= size.width * size.height * 0.7) {
    return { lines, count, crop: null, bounds };
  }
  return {
    lines, count, crop: { x, y, width, height },
    bounds: { x: bounds.x + x / scaleX, y: bounds.y + y / scaleY, width: width / scaleX, height: height / scaleY },
  };
}

function paintDot(bitmap, width, height, cx, cy, radius) {
  for (let y = Math.max(0, cy - radius); y <= Math.min(height - 1, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x <= Math.min(width - 1, cx + radius); x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 > radius ** 2) continue;
      const offset = (y * width + x) * 4;
      bitmap[offset] = 255;
      bitmap[offset + 1] = radius === 2 ? 255 : 0;
      bitmap[offset + 2] = 255;
      bitmap[offset + 3] = 255;
    }
  }
}

// Electron bitmaps use premultiplied BGRA. Blend the two ink canvases over the
// protected capture, preserving marker alpha and the renderer's antialiasing.
export function composeInk(screen, overlay, size, nativeImage) {
  for (const image of [screen, overlay]) {
    const { width, height } = image.getSize();
    if (width !== size.width || height !== size.height) throw Error("Display size changed");
  }
  const bitmap = screen.toBitmap(), ink = overlay.toBitmap();
  if (bitmap.length !== size.width * size.height * 4 || ink.length !== bitmap.length) throw Error("Invalid bitmap");
  let black = true;
  for (let i = 0; i < bitmap.length; i += 4) {
    if (black && (bitmap[i] || bitmap[i+1] || bitmap[i+2])) black = false;
    if (!ink[i+3]) continue;
    const background = 1 - ink[i+3] / 255;
    for (let channel = 0; channel < 3; channel++) {
      bitmap[i+channel] = Math.min(255, ink[i+channel] + Math.round(bitmap[i+channel] * background));
    }
    bitmap[i+3] = 255;
  }
  return { image: nativeImage.createFromBitmap(bitmap, size), black };
}

// Draw at the final JPEG resolution to keep a fixed-width magenta line
// and white outline on both bright and dark backgrounds.
export function markPicture(img, plan, maxWidth, nativeImage) {
  const source = plan.crop ?? { x: 0, y: 0, ...img.getSize() };
  if (plan.crop) img = img.crop(source);
  if (source.width > maxWidth) img = img.resize({ width: maxWidth, quality: "good" });

  const { width, height } = img.getSize();
  const bitmap = img.toBitmap();
  const pixel = p => ({ x: (p.x - source.x) * width / source.width, y: (p.y - source.y) * height / source.height });
  const lines = plan.lines.map(([a, b]) => [pixel(a), pixel(b)]);
  for (const radius of [2, 1]) {
    for (const [a, b] of lines) {
      const dx = b.x - a.x, dy = b.y - a.y;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
      for (let i = 0; i <= steps; i++) {
        paintDot(bitmap, width, height, Math.round(a.x + dx * i / steps), Math.round(a.y + dy * i / steps), radius);
      }
    }
  }
  return nativeImage.createFromBitmap(bitmap, { width, height });
}
