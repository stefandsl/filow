import { arrowGeometry, boundsOf, type ExEl } from "./scene";
import type { Box } from "./layout";

type Point = { x: number; y: number };
export type ConnectorKind = "stacked" | "port" | "corner";
export const isConnectorKind = (kind: string): kind is ConnectorKind => kind === "stacked" || kind === "port" || kind === "corner";

export const isConnector = (e: ExEl) => e.type === "arrow" && (e.points?.length ?? 0) >= 2 &&
  (e.customData?.wb?.role === "edge" || !e.customData?.wb?.role);

function rotate(p: Point, cx: number, cy: number, angle = 0): Point {
  if (!angle) return p;
  const dx = p.x - cx, dy = p.y - cy;
  return { x: cx + dx * Math.cos(angle) - dy * Math.sin(angle), y: cy + dx * Math.sin(angle) + dy * Math.cos(angle) };
}

export function worldArrow(arrow: ExEl): ExEl {
  if (!arrow.angle) return arrow;
  const bounds = boundsOf([arrow])!;
  const points = arrow.points!.map(([x, y]) => rotate({ x: x + arrow.x, y: y + arrow.y },
    bounds.x + bounds.w / 2, bounds.y + bounds.h / 2, arrow.angle));
  return { ...arrow, ...arrowGeometry(points), angle: 0 };
}

function onFace(box: ExEl, point: Point, neighbour: Point, slack: number) {
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const { x, y } = rotate(point, cx, cy, -(box.angle ?? 0));
  // Use the finite face the port joins, including the binding gap outside it.
  const outside = [box.x - x, x - box.x - box.width, box.y - y, y - box.y - box.height];
  const signed = Math.max(...outside);
  const side = outside.indexOf(signed);
  const vertical = side < 2;
  const origin = vertical ? box.y : box.x;
  const length = vertical ? box.height : box.width;
  const along = (vertical ? y : x) - origin;
  const distance = Math.abs(signed);
  if (distance > slack || along < -slack || along > length + slack) return;
  const normal = (vertical ? x : y) + (side % 2 ? 1 : -1) * Math.max(0, -signed);
  return {
    side, along, length, distance,
    branch: rotate(neighbour, cx, cy, -(box.angle ?? 0))[vertical ? "y" : "x"],
    corner: distance < 8 && Math.min(Math.abs(along), Math.abs(length - along)) < 8,
    place: (fraction: number) => {
      const at = origin + fraction * length;
      return rotate(vertical ? { x: normal, y: at } : { x: at, y: normal }, cx, cy, box.angle);
    },
  };
}

// Port spacing and corner clearance are measured along rectangular node faces.
const isPortBox = (e: ExEl) => e.type === "rectangle" && e.id !== "wb-frame" && e.customData?.wb?.role !== "mark";

type Port = NonNullable<ReturnType<typeof onFace>> & { arrow: ExEl; index: number };
export function portGroups(arrows: ExEl[], byId: Map<string, ExEl>) {
  const groups = new Map<string, { box: ExEl; ports: Port[] }>();
  const boxes = [...byId.values()].filter(isPortBox);
  for (const raw of arrows) {
    const arrow = worldArrow(raw);
    for (const end of [false, true]) {
      const binding = end ? arrow.endBinding : arrow.startBinding;
      const index = end ? arrow.points!.length - 1 : 0;
      const [dx, dy] = arrow.points![index];
      const point = { x: arrow.x + dx, y: arrow.y + dy };
      const [nx, ny] = arrow.points![end ? index - 1 : 1];
      const neighbour = { x: arrow.x + nx, y: arrow.y + ny };
      const bound = binding && byId.get(binding.elementId);
      // Imported drawings can have a visible attachment without binding metadata.
      const candidates = binding ? (bound && isPortBox(bound) ? [bound] : []) :
        arrow.customData?.wb ? [] : boxes;
      let closest: { box: ExEl; port: Port } | undefined;
      for (const box of candidates) {
        const face = onFace(box, point, neighbour, Math.max(4, (binding?.gap ?? 0) + 1));
        if (face && (!closest || face.distance < closest.port.distance))
          closest = { box, port: { ...face, arrow, index } };
      }
      if (!closest) continue;
      const { box, port } = closest;
      const key = JSON.stringify([box.id, port.side]);
      const group = groups.get(key) ?? { box, ports: [] };
      group.ports.push(port);
      groups.set(key, group);
    }
  }
  return groups;
}

/** Keep separate groups in order along the face. Fan crowded ports in the
 * direction of their branches, so their outgoing strokes do not cross. */
export function fanOrder(ports: Port[]) {
  const sorted = [...ports].sort((a, b) => a.along - b.along);
  let start = 0;
  while (start < sorted.length) {
    const minimum = sorted[start].length < 80 ? 8 : 12;
    let end = start + 1;
    while (end < sorted.length && sorted[end].along - sorted[end - 1].along < minimum) end++;
    const cluster = sorted.slice(start, end).sort((a, b) => a.branch - b.branch);
    sorted.splice(start, cluster.length, ...cluster);
    start = end;
  }
  return sorted;
}

function segments(pts: Point[]) {
  return pts.slice(1).flatMap((b, i) => {
    const a = pts[i], dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    return length ? [{ a, b, ux: dx / length, uy: dy / length, length }] : [];
  });
}

type Segment = ReturnType<typeof segments>[number];

// Clip the other segment to the four-unit strip around this stroke, then project
// its covered interval onto the stroke. Opposite directions are equivalent.
function sharedInterval(s: Segment, other: Segment) {
  if (Math.abs(s.ux * other.ux + s.uy * other.uy) < Math.cos(Math.PI / 18)) return;
  const x = other.a.x - s.a.x, y = other.a.y - s.a.y;
  const normal = y * s.ux - x * s.uy;
  const slope = other.uy * s.ux - other.ux * s.uy;
  let lo = 0, hi = other.length;
  if (Math.abs(slope) < 1e-8) {
    if (Math.abs(normal) > 4) return;
  } else {
    const t1 = (-4 - normal) / slope, t2 = (4 - normal) / slope;
    lo = Math.max(lo, Math.min(t1, t2));
    hi = Math.min(hi, Math.max(t1, t2));
    if (hi <= lo) return;
  }
  const along = x * s.ux + y * s.uy;
  const rate = s.ux * other.ux + s.uy * other.uy;
  const a = along + rate * lo, b = along + rate * hi;
  const start = Math.max(0, Math.min(a, b)), end = Math.min(s.length, Math.max(a, b));
  if (end > start) return { start, end };
}

function stacked(path: Segment[], other: Segment[]) {
  let offset = 0, runStart = 0, runEnd = -Infinity;
  for (const seg of path) {
    const intervals = other.flatMap(s => sharedInterval(seg, s) ?? []).sort((a, b) => a.start - b.start);
    for (const { start, end } of intervals) {
      if (offset + start > runEnd + 0.01) runStart = offset + start;
      runEnd = Math.max(runEnd, offset + end);
      if (runEnd - runStart >= 24 - 1e-6) return true;
    }
    offset += seg.length;
  }
  return false;
}

export function connectorProblems(arrows: ExEl[], byId: Map<string, ExEl>, pathPoints: (e: ExEl, per: number) => Point[]) {
  const problems: { kind: ConnectorKind; ids: string[]; message: string }[] = [];
  const groups = portGroups(arrows, byId);
  // Include imported arrows whose attachments were inferred from their geometry.
  const endBoxes = new Map<string, { start?: string; end?: string }>();
  for (const { box, ports } of groups.values()) {
    for (const { arrow, index } of ports) {
      const ends = endBoxes.get(arrow.id) ?? {};
      ends[index ? "end" : "start"] = box.id;
      endBoxes.set(arrow.id, ends);
    }
  }
  for (const { box, ports } of groups.values()) {
    for (const [i, p] of ports.entries()) {
      if (p.corner) problems.push({ kind: "corner", ids: [p.arrow.id, box.id], message: `arrow ${p.arrow.id} meets a corner of ${box.id}` });
      for (const q of ports.slice(i + 1)) {
        // A chain continues to another box. A return trip crowds both directions at one port.
        if (Boolean(p.index) !== Boolean(q.index) && p.arrow.id !== q.arrow.id) {
          const farP = endBoxes.get(p.arrow.id)?.[p.index ? "start" : "end"];
          const farQ = endBoxes.get(q.arrow.id)?.[q.index ? "start" : "end"];
          if (!farP || farP !== farQ) continue;
        }
        if (Math.abs(p.along - q.along) >= (p.length < 80 ? 8 : 12)) continue;
        if (p.arrow.id === q.arrow.id) {
          problems.push({ kind: "port", ids: [p.arrow.id, box.id], message: `both ends of ${p.arrow.id} share a port on ${box.id}` });
        } else {
          problems.push({ kind: "port", ids: [p.arrow.id, q.arrow.id, box.id], message: `arrows ${p.arrow.id} and ${q.arrow.id} share a port on ${box.id}` });
        }
      }
    }
  }
  const paths = arrows.map(arrow => {
    const e = worldArrow(arrow);
    const points = pathPoints(e, e.roundness && e.points!.length > 2 ? 20 : 1);
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const left = Math.min(...xs), top = Math.min(...ys);
    const bounds: Box = { x: left, y: top, w: Math.max(...xs) - left, h: Math.max(...ys) - top };
    return { bounds, segments: segments(points) };
  });
  for (let i = 0; i < arrows.length; i++) for (let j = i + 1; j < arrows.length; j++) {
    const a = paths[i], b = paths[j];
    if (a.bounds.x > b.bounds.x + b.bounds.w + 4 || b.bounds.x > a.bounds.x + a.bounds.w + 4 ||
        a.bounds.y > b.bounds.y + b.bounds.h + 4 || b.bounds.y > a.bounds.y + a.bounds.h + 4) continue;
    if (stacked(a.segments, b.segments) || stacked(b.segments, a.segments))
      problems.push({ kind: "stacked", ids: [arrows[i].id, arrows[j].id], message: `arrows ${arrows[i].id} and ${arrows[j].id} share a stroke` });
  }
  return problems;
}
