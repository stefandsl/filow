import type { OkFilowCapture } from "./bridge";

// The capture already fits in 512 pixels. Keep small glyphs at that resolution.
// Across all tiles, tolerate a single narrow vertical stroke (a blinking caret).
export function sameTiles(a: Uint8ClampedArray, b: Uint8ClampedArray, width: number, height: number) {
  if (a.length !== b.length || a.length !== width * height * 4) return false;
  let left = width, right = -1, top = height, bottom = -1;
  const tile = new Uint8Array(16 * 16);
  for (let ty = 0; ty < height; ty += 16) {
    for (let tx = 0; tx < width; tx += 16) {
      const rows = Math.min(16, height - ty);
      const columns = Math.min(16, width - tx);
      let peak = 0;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < columns; x++) {
          const i = ((ty + y) * width + tx + x) * 4;
          const delta = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i+1] - b[i+1]), Math.abs(a[i+2] - b[i+2]));
          tile[y * 16 + x] = delta;
          peak = Math.max(peak, delta);
        }
      }
      if (peak < 8) continue;
      // JPEG ringing around a caret is weaker than its stroke. Keep the threshold
      // local so a bright caret cannot hide a low-contrast edit in another cell.
      const threshold = Math.max(8, peak / 4);
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < columns; x++) {
          if (tile[y * 16 + x] < threshold) continue;
          left = Math.min(left, tx + x);
          right = Math.max(right, tx + x);
          top = Math.min(top, ty + y);
          bottom = Math.max(bottom, ty + y);
          if (right - left > 1 || bottom - top > 31) return false;
        }
      }
    }
  }
  return right < left || bottom - top >= 2;
}

async function pixels(url: string) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(512, img.naturalWidth);
  canvas.height = Math.max(1, Math.round(img.naturalHeight * canvas.width / img.naturalWidth));
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

export async function sameCapture(a: OkFilowCapture, b: OkFilowCapture, decode: typeof pixels = pixels) {
  if (a.userInk || b.userInk || a.marked.length || b.marked.length || !a.images.length
    || a.images.length !== b.images.length || JSON.stringify(a.screens) !== JSON.stringify(b.screens)
    || JSON.stringify(a.displays) !== JSON.stringify(b.displays)) return false;
  for (let i = 0; i < a.images.length; i++) {
    if (a.images[i] === b.images[i]) continue;
    const [old, fresh] = await Promise.all([decode(a.images[i]), decode(b.images[i])]);
    if (old.width !== fresh.width || old.height !== fresh.height || !sameTiles(old.data, fresh.data, old.width, old.height)) return false;
  }
  return true;
}
