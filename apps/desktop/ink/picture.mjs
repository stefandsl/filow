import { segments } from "./model.mjs";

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
