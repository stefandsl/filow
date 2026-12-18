// Password fields blacked out of a picture: where, by how much, and when the cloud route holds it.
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
type Rect = { x: number; y: number; width: number; height: number };
const { passwordRects, holdReason, pictureRects, fillBlack, maskForSave, MARGIN_PX } = require("./okfilow-mask.js") as {
  passwordRects(scan: unknown): Rect[];
  holdReason(privacy: unknown, leaves: boolean): string;
  pictureRects(rects: Rect[], display: Rect, size: { width: number; height: number }, margin?: number): Array<{ x1: number; y1: number; x2: number; y2: number }>;
  fillBlack(img: unknown, rects: Array<{ x1: number; y1: number; x2: number; y2: number }>, nativeImage: unknown): unknown;
  maskForSave(img: unknown, privacy: unknown, display: Rect | null, nativeImage: unknown): { img: unknown; count: number; why: string };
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
    ["a window of a program run as administrator: all of it is blacked out, not held", { scan: scan({ passwords: { rects: [], covered: [rect], front: "ok", held: "" } }) }, ""],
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
describe("a picture saved to a file (ink saves to Pictures) fails closed, also on this PC", () => {
  const size = { width: 20, height: 10 };
  const img = (px: Buffer) => ({ getSize: () => size, toBitmap: () => px, isEmpty: () => false });
  const nativeImage = { createFromBitmap: (px: Buffer) => img(Buffer.from(px)) };
  const display = { x: 0, y: 0, width: 20, height: 10 };
  const white = () => img(Buffer.alloc(20 * 10 * 4, 255));
  const search = (held: string, rects: Rect[] = []) => ({ scan: { elements: [], passwords: { rects, front: "ok", held } }, rects: [display], miss: null });
  it.each([
    ["timeout", search("timeout")],
    ["failed", search("failed")],
   ["timeout", { scan: null, rects: [], miss: "timeout" }],
    ["missing", { scan: null, rects: [], miss: "missing" }],
    ["search unknown", { scan: { elements: [] }, rects: [display], miss: null }],
  ])("not saved when %s", (why, privacy) => {
    expect(maskForSave(white(), privacy, display, nativeImage)).toEqual({ img: null, count: 0, why });
  });
  it("saved with the fields black when every search ended well; a screen whose place is unknown is not saved", () => {
    const got = maskForSave(white(), search("", [{ x: 8, y: 4, width: 2, height: 2 }]), display, nativeImage);
    expect(got.why).toBe("");
    expect(got.count).toBe(1);
    const px = (got.img as { toBitmap(): Buffer }).toBitmap();
    expect([...px.subarray((5 * 20 + 9) * 4, (5 * 20 + 9) * 4 + 4)]).toEqual([0, 0, 0, 255]);
    // a window of a program run as administrator: all of it black, saved
    const admin = { scan: { elements: [], passwords: { rects: [], covered: [{ x: 0, y: 0, width: 10, height: 10 }], front: "ok", held: "" } }, rects: [display], miss: null };
    const covered = maskForSave(white(), admin, display, nativeImage);
    expect(covered.why).toBe("");
    const cpx = (covered.img as { toBitmap(): Buffer }).toBitmap();
    expect([...cpx.subarray((9 * 20 + 9) * 4, (9 * 20 + 9) * 4 + 4)]).toEqual([0, 0, 0, 255]);
    expect([...cpx.subarray((9 * 20 + 19) * 4, (9 * 20 + 19) * 4 + 4)]).toEqual([255, 255, 255, 255]);
    expect(maskForSave(white(), search(""), null, nativeImage).why).toBe("failed");
    // nothing to ask (not Windows): saved as it is
    expect(maskForSave(white(), { scan: null, rects: [], miss: null }, display, nativeImage).why).toBe("");
  });
});