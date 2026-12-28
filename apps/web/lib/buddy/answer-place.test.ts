import { describe, expect, it } from "vitest";
import { answerPoints, mediaCenter, placeCards } from "./answer-place";
import { pointToDisplay, type BuddyMark } from "./prompt";
import type { ElementRect } from "./snap";

const D1 = { index: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
const D2 = { index: 2, bounds: { x: 1920, y: -200, width: 1280, height: 1024 } };
const displays = [D1, D2];
const base = { anchor: null, visuals: true, points: [], marks: [], drawn: [], displays, rects: [] as ElementRect[], target: "here" };

describe("answerPoints", () => {
  it("the user's ink anchor wins over the model's points, with the plain label", () => {
    const r = answerPoints({ ...base, anchor: { x: 5, y: 6 }, points: [{ x: 500, y: 500, label: "x", screen: 1 }] });
    expect(r).toEqual({ points: [{ x: 5, y: 6, label: "here" }], keepOff: null });
  });

  it("with visuals off the anchor is ignored: the model's points go on their displays; a gone display drops its point", () => {
    const p = { x: 250, y: 750, label: "Save", screen: 2 };
    const r = answerPoints({ ...base, anchor: { x: 5, y: 6 }, visuals: false, points: [p, { ...p, screen: 9 }] });
    expect(r.points).toEqual([{ ...pointToDisplay(p, D2.bounds), label: "Save" }]);
    expect(r.keepOff).toBeNull();
  });

  it("no point and no mark: nowhere to go", () => {
    expect(answerPoints(base)).toEqual({ points: [], keepOff: null });
  });

  it("a box mark alone: the pointer flies to its middle and keeps off its box", () => {
    const box: BuddyMark = { kind: "box", x1: 300, y1: 200, x2: 100, y2: 100, label: "", screen: 1 };
    const r = answerPoints({ ...base, marks: [box], drawn: [box] });
    expect(r.keepOff).toEqual({ left: 100, right: 300, top: 100, bottom: 200 });
    expect(r.points).toEqual([{ x: 200, y: 150, label: "here" }]);
  });

  it("a mark on a named thing flies to that thing, named after it unless the mark has a label", () => {
    const el: ElementRect = { name: "Send", screen: 1, left: 400, top: 300, right: 500, bottom: 340 };
    const arrow: BuddyMark = { kind: "arrow", x1: 380, y1: 280, x2: 450, y2: 320, label: "", screen: 1 };
    const r = answerPoints({ ...base, rects: [el], marks: [arrow], drawn: [arrow] });
    expect(r.keepOff).toEqual(el);
    expect(r.points).toEqual([{ x: 450, y: 320, label: "Send" }]);
    const labelled = answerPoints({ ...base, rects: [el], marks: [arrow], drawn: [{ ...arrow, label: "Press" }] });
    expect(labelled.points[0].label).toBe("Press");
  });

  it("a box mark over a named thing keeps off that thing, not its own rough box", () => {
    const el: ElementRect = { name: "Send", screen: 1, left: 400, top: 300, right: 500, bottom: 340 };
    const box: BuddyMark = { kind: "box", x1: 395, y1: 295, x2: 505, y2: 345, label: "", screen: 1 };
    const r = answerPoints({ ...base, rects: [el], marks: [box], drawn: [box] });
    expect(r.keepOff).toBe(el);
    expect(r.points).toEqual([{ x: 450, y: 320, label: "Send" }]);
  });

  it("a thing larger than its display's limit is not a target (the display's bounds are passed)", () => {
    const small = { index: 1, bounds: { x: 0, y: 0, width: 100, height: 100 } };
    const huge: ElementRect = { name: "Window", screen: 1, left: 0, top: 0, right: 100, bottom: 100 };
    const b: BuddyMark = { kind: "box", x1: 0, y1: 0, x2: 100, y2: 100, label: "", screen: 1 };
    const r = answerPoints({ ...base, displays: [small], rects: [huge], marks: [b], drawn: [b] });
    expect(r.points).toEqual([{ x: 50, y: 50, label: "here" }]);
    expect(r.keepOff).not.toBe(huge);
  });

  it("circle, underline and arrow marks on nothing: their own spot, no box to keep off", () => {
    const at = (m: BuddyMark) => answerPoints({ ...base, marks: [m], drawn: [m] });
    expect(at({ kind: "circle", x: 70, y: 80, r: 9, label: "c", screen: 1 })).toEqual({ points: [{ x: 70, y: 80, label: "c" }], keepOff: null });
    expect(at({ kind: "underline", x1: 10, x2: 50, y: 100, label: "", screen: 1 }).points).toEqual([{ x: 30, y: 96, label: "here" }]);
    expect(at({ kind: "arrow", x1: 1, y1: 2, x2: 3, y2: 4, label: "", screen: 1 }).points).toEqual([{ x: 3, y: 4, label: "here" }]);
  });

  it("only the first placed mark counts, and only on a display that exists; marks the placing dropped give nothing", () => {
    const off: BuddyMark = { kind: "circle", x: 1, y: 1, r: 1, label: "", screen: 7 };
    expect(answerPoints({ ...base, marks: [off], drawn: [off] })).toEqual({ points: [], keepOff: null });
    expect(answerPoints({ ...base, marks: [off], drawn: [] })).toEqual({ points: [], keepOff: null });
    const on: BuddyMark = { kind: "circle", x: 5, y: 5, r: 1, label: "", screen: 1 };
    expect(answerPoints({ ...base, marks: [off, on], drawn: [off, on] })).toEqual({ points: [], keepOff: null });
  });

  it("points win over marks: a mark never adds a second stop", () => {
    const p = { x: 500, y: 500, label: "P", screen: 1 };
    const m: BuddyMark = { kind: "circle", x: 9, y: 9, r: 1, label: "", screen: 1 };
    const r = answerPoints({ ...base, points: [p], marks: [m], drawn: [m] });
    expect(r.points).toHaveLength(1);
    expect(r.keepOff).toBeNull();
  });
});

describe("placeCards", () => {
  it("puts each card on its display, keeps the picture subject, and drops a card on a gone display", () => {
    const card = { x: 500, y: 250, title: "Rome", text: "Capital", photo: "Rome", screen: 2 };
    const placed = placeCards([card, { ...card, screen: 5 }], displays);
    expect(placed).toEqual([{ lookup: "Rome", card: { ...pointToDisplay({ x: 500, y: 250, label: "", screen: 2 }, D2.bounds), title: "Rome", text: "Capital", photo: "" } }]);
  });

  it("our own drawing becomes the card's picture as an SVG data link", () => {
    const svg = "<svg xmlns='http://www.w3.org/2000/svg'/>";
    const [p] = placeCards([{ x: 0, y: 0, title: "t", text: "", photo: "", svg, screen: 1 }], displays);
    expect(p.lookup).toBe("");
    expect(p.card.photo).toBe(`data:image/svg+xml;base64,${btoa(svg)}`);
  });
});

describe("mediaCenter", () => {
  it("the middle of the display under the cursor, rounded", () => {
    expect(mediaCenter([{ index: 1 }, { index: 2, cursor: true }], [D1, { index: 2, bounds: { x: 1920, y: -200, width: 1281, height: 1025 } }])).toEqual({ x: 2561, y: 313 });
  });

  it("no cursor: display 1; a cursor screen with no display: the first display; no display: 0,0", () => {
    expect(mediaCenter([{ index: 2 }], [D2, D1])).toEqual({ x: 960, y: 540 });
    expect(mediaCenter([{ index: 3, cursor: true }], [D2, D1])).toEqual({ x: 2560, y: 312 });
    expect(mediaCenter([], [])).toEqual({ x: 0, y: 0 });
  });
});
