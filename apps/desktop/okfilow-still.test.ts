import { expect, it } from "vitest";
import { createRequire } from "node:module";
const { stillKey } = createRequire(import.meta.url)("./okfilow-still.js");

const W = 512, H = 288;
function image(paint: [number, number][] = []) {
  const px = Buffer.alloc(W * H);
  for (const [x, y] of paint) px[y * W + x] = 255;
  return {
    getSize: () => ({ width: W, height: H }),
    toBitmap: () => px,
    crop: (r: { x: number; y: number; width: number; height: number }) => ({
      toBitmap: () => Buffer.concat(Array.from({ length: r.height }, (_, i) => px.subarray((r.y + i) * W + r.x, (r.y + i) * W + r.x + r.width))),
    }),
  };
}
const bounds = { x: -1920, y: 0, width: 1920, height: 1080 };

it.each([
  ["bottom", { x: -1920, y: 0, width: 1920, height: 1032 }, [400, 280], [400, 270]],
  ["top", { x: -1920, y: 48, width: 1920, height: 1032 }, [400, 8], [400, 18]],
  ["left", { x: -1872, y: 0, width: 1872, height: 1080 }, [8, 100], [18, 100]],
  ["right", { x: -1920, y: 0, width: 1872, height: 1080 }, [505, 100], [494, 100]],
] as const)("ignores a change in a taskbar at the %s and sees one pixel outside it", (_side, workArea, bar, content) => {
  const still = stillKey(image(), { bounds, workArea });
  expect(stillKey(image([[...bar]]), { bounds, workArea })).toBe(still);
  expect(stillKey(image([[...content]]), { bounds, workArea })).not.toBe(still);
});

it("takes an app docked to the side for content, not for a taskbar", () => {
  const workArea = { x: -1520, y: 0, width: 1520, height: 1080 };
  expect(stillKey(image([[40, 100]]), { bounds, workArea })).not.toBe(stillKey(image(), { bounds, workArea }));
});

it("sees the whole picture when no taskbar is shown", () => {
  for (const workArea of [bounds, undefined]) {
    for (const at of [[0, 0], [511, 287]] as [number, number][]) {
      expect(stillKey(image([at]), { bounds, workArea })).not.toBe(stillKey(image(), { bounds, workArea }));
    }
  }
});
