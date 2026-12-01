const { localRect } = require("./okfilow-move");

// Validated global DIP rectangles become local to each overlay window.
function overlayRects(value, b) {
  if (!Array.isArray(value)) return [];
  return value.filter(r => r && [r.left, r.top, r.right, r.bottom].every(Number.isFinite)
    && r.right > r.left && r.bottom > r.top
    && r.right > b.x && r.left < b.x + b.width && r.bottom > b.y && r.top < b.y + b.height)
    .slice(0, 300).map(r => ({ left: r.left - b.x, top: r.top - b.y, right: r.right - b.x, bottom: r.bottom - b.y }));
}
// Keep each overlay's last pill bounds local to its display.
function inkPlacement(overlays, getPanel) {
  const reports = new WeakMap();
  return {
    forget: w => reports.delete(w),
    receive(sender, rects) {
      const w = [...overlays.values()].find(win => !win.isDestroyed() && win.webContents === sender);
      if (!w || !Array.isArray(rects)) return false;
      reports.set(w, rects.slice(0, 1).filter(r => r &&
        [r.left, r.top, r.right, r.bottom].every(Number.isFinite) && r.right > r.left && r.bottom > r.top));
      return true;
    },
    forDisplay(display) {
      const w = overlays.get(display.id);
      const rects = w && !w.isDestroyed() && w.isVisible() ? reports.get(w) || [] : [];
      const panel = getPanel();
      const panelRect = panel && !panel.isDestroyed() && panel.isVisible() && localRect(panel.getBounds(), display.bounds);
      return panelRect ? [...rects, panelRect] : rects;
    },
  };
}
module.exports = { overlayRects, inkPlacement };
