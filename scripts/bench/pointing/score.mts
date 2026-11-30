export function score(point: {
  x: number;
  y: number;
} | undefined, rect: number[]) {
  if (!point) return {
    result: "miss",
    distance: null,
    dy: null
  };
  const [left, top, right, bottom] = rect;
  const hit = point.x >= left && point.x < right && point.y >= top && point.y < bottom;
  const distance = Math.hypot(Math.max(left - point.x, 0, point.x - right), Math.max(top - point.y, 0, point.y - bottom));
  return {
    result: hit ? "hit" : distance <= 20 ? "near" : "miss",
    distance,
    dy: point.y - (top + bottom) / 2
  };
}
