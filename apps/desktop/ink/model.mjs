// Store screen-space DIPs. Only the backing canvas uses physical pixels.
export function screenPoint(display, x, y) {
  return { x: display.bounds.x + x, y: display.bounds.y + y };
}

export function viewport(display, scale) {
  const { x, y, width, height } = display.bounds;
  return { width: Math.round(width * scale), height: Math.round(height * scale),
    transform: [scale, 0, 0, scale, -x * scale, -y * scale] };
}

export function laserAlpha(time, now) {
  return Math.max(0, Math.min(1, 1 - (now - time) / 1500));
}

export function segments(stroke) {
  const p = stroke.points, a = p[0], b = p[p.length - 1];
  if (stroke.tool === "rect") {
    const c = { x: a.x, y: b.y }, d = { x: b.x, y: a.y };
    return [[a,c], [c,b], [b,d], [d,a]];
  }
  if (stroke.tool === "arrow") {
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const head = Math.min(12 + stroke.width, Math.hypot(b.x-a.x,b.y-a.y) / 2);
    return [[a,b], ...[-0.55,0.55].map(offset => [b, {
      x: b.x - head * Math.cos(angle + offset), y: b.y - head * Math.sin(angle + offset) }])];
  }
  return p.length === 1 ? [[a,a]] : p.slice(1).map((b,i) => [p[i], b]);
}

function nearSegment(point, [a,b], tolerance) {
  const dx = b.x-a.x, dy = b.y-a.y;
  const t = Math.max(0, Math.min(1, ((point.x-a.x)*dx + (point.y-a.y)*dy) / (dx*dx + dy*dy || 1)));
  return Math.hypot(point.x-a.x-t*dx, point.y-a.y-t*dy) <= tolerance;
}

export function inkModel() {
  const strokes = [];
  return {
    strokes,
    add(stroke) { if (stroke.points.length && stroke.tool !== "laser") strokes.push(stroke); },
    undo() { return strokes.pop(); },
    clear() { strokes.length = 0; },
    erase(point) {
      const index = strokes.findLastIndex(s => segments(s).some(seg => nearSegment(point, seg, 5 + s.width/2)));
      if (index < 0) return false;
      strokes.splice(index, 1);
      return true;
    },
  };
}
