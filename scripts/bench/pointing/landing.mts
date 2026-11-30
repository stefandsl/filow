// Replay model-only marks through the panel's fallback and the overlay's actual landing planner.
import fs from "node:fs";
import path from "node:path";
import { score } from "./score.mts";
import { markToDisplay, parseBuddyAnswer } from "../../../apps/web/lib/buddy/prompt";
import { planFlight } from "../../../apps/web/lib/buddy/pointer-flight";
const [dir, arm, mode = "corner"] = process.argv.slice(2);
if (!["corner", "center"].includes(mode)) throw Error("Use corner or center");
const manifest = JSON.parse(fs.readFileSync(new URL("./fixtures/cases.json", import.meta.url), "utf8"));
const byId = new Map<string, {
  scale: number;
  width: number;
  height: number;
}>(manifest.map((c: {
  id: string;
}) => [c.id, c]));
const name = arm + "-" + mode;
const input = fs.readFileSync(path.join(dir, arm + ".jsonl"), "utf8").trim().split("\n");
const output = input.map(line => {
  const r = JSON.parse(line);
  const c = byId.get(r.id)!;
  const bounds = {
    x: 0,
    y: 0,
    width: c.width / c.scale,
    height: c.height / c.scale
  };
  const parsed = parseBuddyAnswer(r.raw, [{
    index: 1,
    ...bounds
  }]);
  const mark = parsed.marks[0];
  if (r.point || !mark) return line;
  const m = markToDisplay(mark, bounds);
  const box = m.kind === "box" ? {
    left: Math.min(m.x1, m.x2),
    right: Math.max(m.x1, m.x2),
    top: Math.min(m.y1, m.y2),
    bottom: Math.max(m.y1, m.y2)
  } : null;
  const at = box ? {
    x: (box.left + box.right) / 2,
    y: (box.top + box.bottom) / 2
  } : m.kind === "circle" ? {
    x: m.x,
    y: m.y
  } : m.kind === "underline" ? {
    x: (m.x1 + m.x2) / 2,
    y: m.y - 4
  } : {
    x: m.x2,
    y: m.y2
  };
  // Historical center-only trial. The shipped planner uses the corner of a target rectangle.
  const tip = mode === "center" && box ? at : planFlight(null, at, box ? [box] : [], bounds, 100).to;
  const px = {
    x: tip.x * c.scale,
    y: tip.y * c.scale
  };
  return JSON.stringify({
    ...r,
    mark: m.kind,
    px,
    ...score(px, r.rect),
    relocationY: (tip.y - at.y) * c.scale
  });
});
fs.writeFileSync(path.join(dir, name + ".jsonl"), output.join("\n") + "\n", {
  flag: "wx"
});
