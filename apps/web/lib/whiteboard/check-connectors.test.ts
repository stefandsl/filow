import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkScene, fixOps } from "./check";
import { isConnectorKind } from "./connectors";
import { applyEdits, applyOps, noEdits } from "./doc";
import { sceneFromLayout, type ExEl } from "./scene";
import { layoutBoard } from "./layout";
import { validateLesson } from "./lesson";
import records from "./fixtures/cloud-r3.json";

const boards: Array<{ source: string; expected: string; elements: ExEl[] }> =
  JSON.parse(readFileSync(new URL("./fixtures/connector-boards.json", import.meta.url), "utf8"));

describe("frozen connector boards", () => {
  for (const { source, expected, elements } of boards) {
    it(source, () => {
      const scene = { elements, files: {} };
      const before = checkScene(scene);
      expect(before.filter(p => isConnectorKind(p.kind)).map(p => p.kind)).toEqual(expected === "clean" ? [] : [expected]);
      if (expected === "clean") return;
      const { edits, skipped } = applyOps(scene, noEdits(), fixOps(scene, before));
      expect(skipped).toEqual([]);
      const after = checkScene(applyEdits(scene, edits));
      expect(after.filter(p => isConnectorKind(p.kind))).toEqual([]);
      expect(after.filter(p => !before.some(b => b.message === p.message))).toEqual([]);
    });
  }

  it("checks a forty-element lesson in under five milliseconds (median of fifty runs)", () => {
    const lesson = boards.find(b => b.elements.length === 39)!;
    const scene = { elements: [...lesson.elements, { type: "rectangle", id: "extra", x: 4, y: 4, width: 8, height: 8 }], files: {} };
    const timings = Array.from({ length: 50 }, () => {
      const start = performance.now();
      checkScene(scene);
      return performance.now() - start;
    }).sort((a, b) => a - b);
    const median = (timings[24] + timings[25]) / 2;
    console.info(`40-element board: ${median.toFixed(3)} ms median`);
    expect(median).toBeLessThan(5);
  });
});


describe("connector geometry at the cutoff", () => {
  const line = (id: string, x: number, y: number, dx: number, dy = 0): ExEl => ({
    id, type: "arrow", x, y, width: Math.abs(dx), height: Math.abs(dy), points: [[0, 0], [dx, dy]],
  });
  const kinds = (...elements: ExEl[]) => checkScene({ elements, files: {} }).map(p => p.kind);

  it("requires a continuous 24-unit run, including a reversed unbound arrow", () => {
    const a = line("a", 0, 0, 120);
    expect(kinds(a, line("b", 90, 4, -24))).toEqual(["stacked"]);
    expect(kinds(a, line("b", 90, 4.1, -24))).toEqual([]);
    expect(kinds(a, line("b", 90, 0, -23.9))).toEqual([]);
    expect(kinds(a, line("b", 60, -30, 0, 60))).toEqual([]);
    const b = { ...line("b", 0, 0, 120), points: [[0, 0], [15, 0], [40, 40], [90, 40], [105, 0], [120, 0]] } as ExEl;
    expect(kinds(a, b)).toEqual([]);
  });

  it.each([[79, 8], [80, 12]])("uses the finite edge length %i and permits a head-to-tail joint", (height, gap) => {
    const box = { id: "box", type: "rectangle", x: 0, y: 0, width: 80, height };
    const a = line("a", 80, 24, 60, -40);
    expect(kinds(box, a, line("b", 80, 24 + gap - 0.1, 60, 40))).toEqual(["port"]);
    expect(kinds(box, a, line("b", 80, 24 + gap, 60, 40))).toEqual([]);
    expect(kinds(box, a, line("b", 140, 64, -60, -40))).toEqual([]);
    expect(kinds(box, line("b", 80, 7.9, 60))).toEqual(["corner"]);
    expect(kinds(box, line("b", 80, 8, 60))).toEqual([]);
  });

  it("fans shared ports toward their branches when scene order runs the other way", () => {
    const box = { id: "box", type: "rectangle", x: 0, y: 0, width: 80, height: 90 };
    const scene = { elements: [box, line("lower", 80, 45, 90, 40), line("upper", 80, 45, 90, -40)], files: {} };
    const repaired = applyEdits(scene, applyOps(scene, noEdits(), fixOps(scene, checkScene(scene))).edits);
    const [, lower, upper] = repaired.elements;
    expect(upper.y).toBeLessThan(lower.y);
    expect(checkScene(repaired)).toEqual([]);
  });

  it("keeps offset lesson ports attached after spreading them away from corners", () => {
    const lesson = validateLesson(records[3].lesson, { maxSteps: 12, sketch: true })!;
    const scene = sceneFromLayout(layoutBoard(lesson, 1, "wide"));
    const found = checkScene(scene);
    expect(found.filter(p => p.kind === "corner")).toHaveLength(4);
    const repaired = applyEdits(scene, applyOps(scene, noEdits(), fixOps(scene, found)).edits);
    expect(checkScene(repaired)).toEqual([]);
    for (const arrow of scene.elements.filter(e => e.type === "arrow")) {
      const after = repaired.elements.find(e => e.id === arrow.id)!;
      expect(after.x).toBe(arrow.x);
      expect(after.points!.at(-1)![0]).toBe(arrow.points!.at(-1)![0]);
    }
  });
});
