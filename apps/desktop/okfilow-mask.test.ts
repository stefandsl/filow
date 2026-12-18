// Password fields blacked out of a picture: where, by how much, and when the cloud route holds it.
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
type Rect = { x: number; y: number; width: number; height: number };
const { passwordRects, holdReason, pictureRects, fillBlack, MARGIN_PX } = require("./okfilow-mask.js") as {
  passwordRects(scan: unknown): Rect[];
  holdReason(privacy: unknown, leaves: boolean): string;
  pictureRects(rects: Rect[], display: Rect, size: { width: number; height: number }, margin?: number): Array<{ x1: number; y1: number; x2: number; y2: number }>;
  fillBlack(img: unknown, rects: Array<{ x1: number; y1: number; x2: number; y2: number }>, nativeImage: unknown): unknown;
  MARGIN_PX: number;
};

describe("password rectangles", () => {
  it("takes the password search's rectangles and the walk's flagged rows, nothing else", () => {
    const scan = { elements: [["password field", "Edit", 10, 20, 30, 40, 1], ["OK", "Button", 1, 1, 9, 9], ["bad", "Edit", "x", 1, 9, 9, 1]], passwords: { rects: [{ x: 5, y: 6, width: 7, height: 8 }], front: "ok", held: "" } };
    expect(passwordRects(scan)).toEqual([{ x: 10, y: 20, width: 30, height: 40 }, { x: 5, y: 6, width: 7, height: 8 }]);
    expect(passwordRects(null)).toEqual([]);
    expect(passwordRects({ elements: [] })).toEqual([]);
  });

  it("grows each by the margin, maps physical pixels of a second screen to the picture's pixels, rounds outwards and clips", () => {
    expect(MARGIN_PX).toBeGreaterThanOrEqual(2);
    const display = { x: 1920, y: 0, width: 2560, height: 1440 };
    // a thumbnail at half size
    expect(pictureRects([{ x: 2020, y: 100, width: 200, height: 40 }], display, { width: 1280, height: 720 }, 4)).toEqual([{ x1: 48, y1: 48, x2: 152, y2: 72 }]);
    // past the edge: clipped; on another screen: nothing
    expect(pictureRects([{ x: 1910, y: -10, width: 30, height: 30 }], display, { width: 2560, height: 1440 }, 4)).toEqual([{ x1: 0, y1: 0, x2: 24, y2: 24 }]);
    expect(pictureRects([{ x: 0, y: 0, width: 100, height: 100 }], display, { width: 2560, height: 1440 }, 4)).toEqual([]);
  });

  it("an unreadable picture with something to black out gives null, never the picture as it was", () => {
    const img = { getSize: () => ({ width: 4, height: 4 }), toBitmap: () => Buffer.alloc(8) };
    expect(fillBlack(img, [{ x1: 0, y1: 0, x2: 2, y2: 2 }], { createFromBitmap: () => img })).toBeNull();
    expect(fillBlack(img, [], {})).toBe(img);
  });
});

describe("holding a picture that leaves the PC: it fails closed", () => {
  const rect = { x: 1, y: 2, width: 3, height: 4 };
  const scan = (more: object) => ({ elements: [], ms: 5, partial: false, ...more });
  it.each([
    ["no scan: the helper did not answer in time", { scan: null, miss: "timeout" }, "timeout"],
    ["no scan: no helper in this build", { scan: null, miss: "missing" }, "missing"],
    ["no scan: it failed", { scan: null, miss: "failed" }, "failed"],
    ["no password search in the answer (an old helper)", { scan: scan({}) }, "search unknown"],
    ["a window's password search timed out", { scan: scan({ passwords: { rects: [rect], front: "ok", held: "timeout" } }) }, "timeout"],
    ["the front window's password search failed", { scan: scan({ passwords: { rects: [], front: "failed", held: "failed" } }) }, "failed"],
    ["every search ended well: the fields found are masked", { scan: scan({ passwords: { rects: [rect], front: "ok", held: "" } }) }, ""],
    ["the general walk ran out of time, the search did not", { scan: scan({ failed: true, partial: true, passwords: { rects: [rect], front: "ok", held: "" } }) }, ""],
    ["nothing to ask (not Windows)", { scan: null, miss: null }, ""],
  ])("%s", (_, privacy, why) => {
    expect(holdReason(privacy, true)).toBe(why);
    // on this PC nothing is held for these
    expect(holdReason(privacy, false)).toBe("");
  });
});

describe("two screens at different scaling", () => {
  it("maps a field on the 150% screen to its own picture, at full and at thumbnail size, and to nothing on the other", () => {
    const { scanForShot } = require("./okfilow-uia.js") as { scanForShot(r: unknown, d: unknown[], o: unknown): { privacy(): Promise<{ scan: unknown; rects: Rect[] }> } };
    const displays = [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }, { bounds: { x: 1920, y: 0, width: 1280, height: 720 } }];
    // as screen.dipToScreenRect gives them: the second screen at 150%, its 1280 x 720 DIP are 1920 x 1080 pixels
    const toRect = (b: Rect) => (b.x === 0 ? b : { x: 1920, y: 0, width: 1920, height: 1080 });
    const field = { elements: [], passwords: { rects: [{ x: 2400, y: 300, width: 300, height: 60 }], front: "ok", held: "" } };
    return scanForShot({ scan: async () => field }, displays, { pictures: true, toRect, platform: "win32" }).privacy().then(({ scan, rects }) => {
      const found = passwordRects(scan);
      expect(rects).toEqual([displays[0].bounds, { x: 1920, y: 0, width: 1920, height: 1080 }]);
      expect(pictureRects(found, rects[1], { width: 1920, height: 1080 }, 4)).toEqual([{ x1: 476, y1: 296, x2: 784, y2: 364 }]);
      // a thumbnail of 1280 x 720: two thirds, rounded outwards
      expect(pictureRects(found, rects[1], { width: 1280, height: 720 }, 4)).toEqual([{ x1: 317, y1: 197, x2: 523, y2: 243 }]);
      expect(pictureRects(found, rects[0], { width: 1920, height: 1080 }, 4)).toEqual([]);
    });
  });
});