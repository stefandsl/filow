import { describe, expect, it } from "vitest";
import { checkScene, fixOps } from "./check";
import { isConnectorKind } from "./connectors";
import { applyEdits, applyOps, noEdits } from "./doc";
import type { ExEl } from "./scene";

type P = [number, number];
const rect = (id: string, x: number, y: number, w: number, h: number, extra: Partial<ExEl> = {}): ExEl => ({ id, type: "rectangle", x, y, width: w, height: h, ...extra } as ExEl);
const ellipse = (id: string, x: number, y: number, w: number, h: number): ExEl => ({ id, type: "ellipse", x, y, width: w, height: h } as ExEl);
const arrow = (id: string, pts: P[], o: { s?: string; e?: string; round?: boolean; gap?: number; role?: boolean; angle?: number } = {}): ExEl => {
  const [x0, y0] = pts[0];
  const rel = pts.map(([x, y]) => [x - x0, y - y0]);
  const xs = rel.map(p => p[0]), ys = rel.map(p => p[1]);
  return {
    id, type: "arrow", x: x0, y: y0, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys), points: rel, angle: o.angle ?? 0,
    ...(o.s ? { startBinding: { elementId: o.s, focus: 0, gap: o.gap ?? 4 } } : {}),
    ...(o.e ? { endBinding: { elementId: o.e, focus: 0, gap: o.gap ?? 4 } } : {}),
    ...(o.round ? { roundness: { type: 2 } } : {}),
    ...(o.role ? { customData: { wb: { role: "edge" } } } : {}),
  } as ExEl;
};
const frame = rect("wb-frame", 0, 0, 1200, 900);

const boards: Array<{ name: string; want: string; els: ExEl[] }> = [];
const add = (name: string, want: string, ...els: ExEl[]) => boards.push({ name, want, els: [frame, ...els] });

// 1-2 fan-out / fan-in from one hub point (bound)
add("fanout-3-same-point", "port", rect("hub", 100, 380, 120, 100), rect("t1", 500, 150, 100, 60), rect("t2", 500, 400, 100, 60), rect("t3", 500, 650, 100, 60),
  arrow("f1", [[224, 430], [496, 180]], { s: "hub", e: "t1" }), arrow("f2", [[224, 430], [496, 430]], { s: "hub", e: "t2" }), arrow("f3", [[224, 430], [496, 680]], { s: "hub", e: "t3" }));
add("fanin-3-same-point", "port", rect("hub", 600, 380, 120, 100), rect("s1", 100, 150, 100, 60), rect("s2", 100, 400, 100, 60), rect("s3", 100, 650, 100, 60),
  arrow("g1", [[204, 180], [596, 430]], { s: "s1", e: "hub" }), arrow("g2", [[204, 430], [596, 430]], { s: "s2", e: "hub" }), arrow("g3", [[204, 680], [596, 430]], { s: "s3", e: "hub" }));
// 3 fan-out properly spaced (clean)
add("fanout-spaced-25", "clean", rect("hub", 100, 380, 120, 100), rect("t1", 500, 150, 100, 60), rect("t2", 500, 400, 100, 60), rect("t3", 500, 650, 100, 60),
  arrow("f1", [[224, 405], [496, 180]], { s: "hub", e: "t1" }), arrow("f2", [[224, 430], [496, 430]], { s: "hub", e: "t2" }), arrow("f3", [[224, 455], [496, 680]], { s: "hub", e: "t3" }));
// 4-5 near threshold port 11.9 / 12 on long face
add("port-11.9", "port", rect("hub", 100, 380, 120, 100), rect("t1", 500, 150, 100, 60), rect("t3", 500, 650, 100, 60),
  arrow("f1", [[224, 424], [496, 180]], { s: "hub", e: "t1" }), arrow("f3", [[224, 435.9], [496, 680]], { s: "hub", e: "t3" }));
add("port-12.0", "clean", rect("hub", 100, 380, 120, 100), rect("t1", 500, 150, 100, 60), rect("t3", 500, 650, 100, 60),
  arrow("f1", [[224, 424], [496, 180]], { s: "hub", e: "t1" }), arrow("f3", [[224, 436], [496, 680]], { s: "hub", e: "t3" }));
// 6-7 diagonal stacked near threshold (45 deg, perpendicular offset 3.9 / 4.2, 60 overlap)
const d = (off: number): P => [off / Math.SQRT2, off / Math.SQRT2];
add("diag-stacked-3.9", "stacked", arrow("a", [[300, 600], [500, 400]]), arrow("b", [[350 + d(3.9)[0], 550 + d(3.9)[1]], [400 + d(3.9)[0], 500 + d(3.9)[1]]]));
add("diag-offset-4.2", "clean", arrow("a", [[300, 600], [500, 400]]), arrow("b", [[350 + d(4.2)[0], 550 + d(4.2)[1]], [400 + d(4.2)[0], 500 + d(4.2)[1]]]));
// 8-9 narrow-angle fan from one free point (9 vs 12 degrees)
const ray = (deg: number, len: number, x = 300, y = 300): P => [x + len * Math.cos(deg * Math.PI / 180), y - len * Math.sin(deg * Math.PI / 180)];
add("narrow-fan-9deg-unbound", "stacked", arrow("a", [[300, 300], ray(0, 200)]), arrow("b", [[300, 300], ray(9, 200)]));
add("narrow-fan-12deg-unbound", "clean", arrow("a", [[300, 300], ray(0, 200)]), arrow("b", [[300, 300], ray(12, 200)]));
// 10 self loop on top face, ends 20 apart
add("self-loop", "clean", rect("n", 400, 400, 160, 80), arrow("loop", [[470, 396], [460, 330], [500, 330], [490, 396]], { s: "n", e: "n", round: true }));
// 11 self loop with ends 6 apart (same arrow, crowded)
add("self-loop-tight", "port", rect("n", 400, 400, 160, 80), arrow("loop", [[477, 396], [460, 330], [500, 330], [483, 396]], { s: "n", e: "n", round: true }));
// 12-13 very small boxes
add("small-box-16", "clean", rect("s", 400, 400, 16, 16), rect("t", 700, 392, 100, 32), arrow("a", [[420, 408], [696, 408]], { s: "s", e: "t" }));
add("small-box-14", "corner", rect("s", 400, 400, 14, 14), rect("t", 700, 392, 100, 32), arrow("a", [[418, 407], [696, 407]], { s: "s", e: "t" }));
// 14 right-to-left chain, end near corner of left box
add("rtl-corner", "corner", rect("l", 100, 400, 120, 80), rect("r", 600, 400, 120, 80), arrow("a", [[596, 440], [224, 405]], { s: "r", e: "l" }));
// 15 right-to-left with two ends crowded on left box
add("rtl-port", "port", rect("l", 100, 400, 120, 80), rect("r1", 600, 250, 120, 80), rect("r2", 600, 550, 120, 80),
  arrow("a", [[596, 290], [224, 436]], { s: "r1", e: "l" }), arrow("b", [[596, 590], [224, 444]], { s: "r2", e: "l" }));
// 16 bidirectional pair, 5 px apart (head/tail at both ends)
add("bidirectional-5px", "port", rect("a", 100, 400, 120, 80), rect("b", 600, 400, 120, 80),
  arrow("ab", [[224, 437.5], [596, 437.5]], { s: "a", e: "b" }), arrow("ba", [[596, 442.5], [224, 442.5]], { s: "b", e: "a" }));
// 17 stacked rounded curves offset 2 px
add("rounded-stacked", "stacked", arrow("a", [[100, 500], [300, 300], [500, 500]], { round: true }), arrow("b", [[100, 502], [300, 302], [500, 502]], { round: true }));
// 18 rotated arrow stacked on a horizontal one (rotate 90deg vertical arrow to horizontal)
add("rotated-arrow-stacked", "stacked", arrow("h", [[200, 500], [500, 500]]), arrow("v", [[350, 450], [350, 550]], { angle: Math.PI / 2 }));
// 19 rotated box: arrow at rotated corner
add("rotated-box-corner", "corner", rect("n", 400, 400, 100, 100, { angle: Math.PI / 4 } as Partial<ExEl>), arrow("a", [[450, 400 - 50 * Math.SQRT2 + 50 - 3], [450, 200]]));
// An ellipse has no rectangular face or corner on which to measure box port spacing.
add("ellipse-shared", "clean", ellipse("o", 500, 400, 120, 80), rect("s1", 100, 200, 100, 60), rect("s2", 100, 600, 100, 60),
  arrow("a", [[204, 230], [496, 440]], { s: "s1", e: "o" }), arrow("b", [[204, 630], [496, 440]], { s: "s2", e: "o" }));
// 21 crossing X (not stacked)
add("x-cross", "clean", arrow("a", [[100, 100], [500, 500]]), arrow("b", [[100, 500], [500, 100]]));
// 22 six ports on a 40 px face (cannot spread)
{
  const els: ExEl[] = [rect("hub", 100, 400, 120, 40)];
  for (let i = 0; i < 6; i++) { els.push(rect(`t${i}`, 600, 60 + i * 130, 100, 60)); els.push(arrow(`f${i}`, [[224, 418 + i * 0.8], [596, 90 + i * 130]], { s: "hub", e: `t${i}` })); }
  add("six-ports-40px", "port", ...els);
}
// 23 stacked with a box in the detour space (repair must not cross)
add("stacked-with-obstacles", "stacked", rect("a", 80, 400, 90, 70), rect("b", 620, 400, 90, 70), rect("c", 80, 200, 90, 70), rect("d", 620, 200, 90, 70), rect("o1", 300, 120, 200, 80), rect("o2", 300, 520, 200, 80),
  arrow("x", [[173, 435], [285, 330], [505, 330], [617, 435]], { s: "a", e: "b" }), arrow("y", [[173, 235], [285, 330], [505, 330], [617, 235]], { s: "c", e: "d" }));
// 24 40-element clean grid: 5x4 boxes, arrows between neighbours, ends at face centres
{
  const els: ExEl[] = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) els.push(rect(`n${r}${c}`, 60 + c * 220, 60 + r * 200, 140, 80));
  let k = 0;
  for (let r = 0; r < 4 && k < 19; r++) for (let c = 0; c < 4 && k < 19; c++, k++) els.push(arrow(`h${r}${c}`, [[60 + c * 220 + 144, 100 + r * 200], [60 + (c + 1) * 220 - 4, 100 + r * 200]], { s: `n${r}${c}`, e: `n${r}${c + 1}` }));
  for (let c = 0; c < 3 && k < 19; c++, k++) els.push(arrow(`v${c}`, [[130 + c * 220, 144], [130 + c * 220, 256]], { s: `n0${c}`, e: `n1${c}` }));
  add("grid-39", "clean", ...els);
}
// 25 40-element crowded: same grid but all arrows of row 0 start at one hub point
{
  const els: ExEl[] = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) els.push(rect(`n${r}${c}`, 60 + c * 220, 60 + r * 200, 140, 80));
  for (let r = 1; r < 4; r++) for (let c = 0; c < 5; c++) els.push(arrow(`k${r}${c}`, [[130, 144], [130 + c * 220, 60 + r * 200 - 4]], { s: "n00", e: `n${r}${c}` }));
  add("hub-40-fanout", "port stacked", ...els);
}
// 26 lesson-style role edge arrow ends 7.9 from corner on 80 face (gap 6)
add("lesson-corner", "corner", rect("n1", 100, 100, 200, 80, { customData: { wb: { role: "node" } } } as Partial<ExEl>), rect("n2", 100, 300, 200, 80, { customData: { wb: { role: "node" } } } as Partial<ExEl>),
  arrow("e", [[107.9, 186], [107.9, 294]], { s: "n1", e: "n2", gap: 6, role: true }));
// 27 head-to-tail joint at one point: chain through box edge
add("chain-joint", "clean", rect("m", 400, 400, 120, 80), rect("a", 100, 400, 120, 80), rect("b", 700, 400, 120, 80),
  arrow("in", [[224, 440], [396, 440]], { s: "a", e: "m" }), arrow("out", [[396, 444], [300, 600], [700, 600], [760, 484]], { s: "m", e: "b" }));
// 28 highlight mark rectangle under an unbound arrow end (low opacity mark)
add("mark-rect-unbound", "clean", rect("mk", 400, 400, 200, 30, { opacity: 30, customData: { wb: { role: "mark" } } } as Partial<ExEl>), arrow("a", [[200, 200], [402, 398]]));

// Two arrivals along a curved perimeter have no common straight box edge.
add("ellipse-curved-arrivals", "clean", ellipse("oval", 400, 400, 120, 80),
  arrow("upper", [[200, 240], [412, 416]], { e: "oval" }),
  arrow("lower", [[200, 650], [412, 464]], { e: "oval" }));

// Ellipses and diamonds have no rectangular faces. Their bounding-box corners are empty space.
for (const type of ["ellipse", "diamond"]) {
  add(type + "-bounding-corner", "clean", { ...rect("shape", 400, 400, 120, 80), type },
    arrow("edge", [[200, 200], [398, 402]], { e: "shape" }));
}

// Imported reciprocal links crowd the same two ports even without binding metadata.
add("imported-bidirectional-5px", "port", rect("a", 100, 400, 120, 80), rect("b", 600, 400, 120, 80),
  arrow("ab", [[224, 437.5], [596, 437.5]]), arrow("ba", [[596, 442.5], [224, 442.5]]));

// Slight divergence exercises strip clipping on non-parallel strokes.
for (const [offset, want] of [[3.9, "stacked"], [4.2, "clean"]] as const) {
  const start = d(offset), end = d(offset + 0.05);
  add("oblique-strip-" + offset, want, arrow("a", [[300, 600], [500, 400]]),
    arrow("b", [[350 + start[0], 550 + start[1]], [400 + end[0], 500 + end[1]]]));
}

// Crossing at the midpoint keeps the shared run above 24 px on both sides of the angle cutoff.
for (const [angle, want] of [[9.9, "stacked"], [10.1, "clean"]] as const) {
  add("oblique-angle-" + angle, want, arrow("a", [[200, 300], [400, 300]]),
    arrow("b", [ray(angle, -80), ray(angle, 80)]));
}

describe("adversarial connector boards", () => {
  for (const { name, want, els } of boards) {
    it(name, () => {
      const scene = { elements: els, files: {} };
      const before = checkScene(scene);
      const connectors = before.filter(p => isConnectorKind(p.kind));
      expect([...new Set(connectors.map(p => p.kind))].sort()).toEqual(want === "clean" ? [] : want.split(" "));
      if (name.endsWith("bidirectional-5px")) expect(connectors.map(p => p.ids.at(-1)).sort()).toEqual(["a", "b"]);
      if (name === "self-loop-tight") expect(connectors.map(p => p.ids)).toEqual([["loop", "n"]]);
      if (!connectors.length || name === "hub-40-fanout") return;
      const ops = fixOps(scene, before);
      if (name === "small-box-14" || name === "six-ports-40px") {
        expect(ops).toEqual([]);
        return;
      }
      const { edits, skipped } = applyOps(scene, noEdits(), ops);
      expect(skipped).toEqual([]);
      const after = checkScene(applyEdits(scene, edits));
      expect(after.filter(p => isConnectorKind(p.kind))).toEqual([]);
      expect(after.filter(p => !before.some(q => q.message === p.message))).toEqual([]);
    });
  }
});
