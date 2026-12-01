import { inkModel, screenPoint, viewport, segments, laserAlpha } from "./model.mjs";

const base = document.querySelector("#ink"), committed = base.getContext("2d");
const canvas = document.querySelector("#preview"), preview = canvas.getContext("2d");
const commands = new Map();
const bar = document.querySelector("section"), nav = document.querySelector("nav"), warning = document.querySelector("aside");
const model = inkModel();
// Record the toolbar before switching the native window to click-through, which can trigger a pointer leave.
let restoreTimer;
window.prepareInkPicture = deadline => {
  if (Date.now() >= deadline) throw Error("Picture capture timed out");
  const rect = bar.getBoundingClientRect().toJSON();
  clearTimeout(restoreTimer);
  document.documentElement.classList.add("saving-picture");
  restoreTimer = setTimeout(() => document.documentElement.classList.remove("saving-picture"), deadline - Date.now());
  return rect;
};
window.snapshotInk = (visible = false) => {
  if (!visible) return model.strokes;
  const image = document.createElement("canvas");
  image.width = base.width;
  image.height = base.height;
  const context = image.getContext("2d");
  context.drawImage(base, 0, 0);
  context.drawImage(canvas, 0, 0);
  return image.toDataURL("image/png");
};
const palette = { red: "#e73546", blue: "#2374ff", green: "#14905c", yellow: "#ffd536", black: "#191919" };
let display, labels, tool = "pen", colour = "red", width = 3, keepButton;
let active = false, stroke, pointer, frame = 0, painted = 0, dirty = false, clearPreview = false, trail = [];

function paint(ctx, s, lines, opacity = 1) {
  ctx.strokeStyle = ctx.fillStyle = s.colour;
  ctx.lineWidth = s.width;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.globalAlpha = opacity;
  ctx.beginPath();
  let prev;
  for (const [a,b] of lines) {
    if (a !== prev) ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    prev = b;
  }
  ctx.stroke();
  if (lines.length === 1 && lines[0][0] === lines[0][1]) {
    const p = lines[0][0];
    ctx.beginPath(); ctx.arc(p.x, p.y, s.width/2, 0, Math.PI*2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function drawStroke(ctx, s) { paint(ctx, s, segments(s), s.tool === "marker" ? 0.4 : 1); }
function schedule() { if (!frame) frame = requestAnimationFrame(render); }
function render(now) {
  frame = 0;
  const { x, y, width: w, height: h } = display.bounds;
  if (dirty) {
    committed.clearRect(x, y, w, h);
    for (const saved of model.strokes) drawStroke(committed, saved);
    dirty = false;
  }
  if (clearPreview || trail.length || (stroke && stroke.tool !== "pen")) {
    preview.clearRect(x, y, w, h);
    painted = 0;
    clearPreview = false;
  }
  if (stroke && painted < stroke.points.length) {
    const points = stroke.points.slice(Math.max(0, painted - 1));
    drawStroke(preview, { ...stroke, points });
    painted = stroke.points.length;
  }
  trail = trail.filter(s => laserAlpha(s.time, now) > 0);
  for (const s of trail) paint(preview, s, [[s.a,s.b]], laserAlpha(s.time, now));
  if (trail.length) schedule();
}
let contactTool;
function sample(e) {
  const drawing = contactTool ?? tool;
  const events = e.getCoalescedEvents?.() || [];
  for (const p of events.length ? events : [e]) {
    const at = screenPoint(display, p.clientX, p.clientY);
    if (drawing === "eraser") dirty = model.erase(at) || dirty;
    else if (drawing === "laser") {
      const last = trail.at(-1);
      const a = last && last.pointer === e.pointerId ? last.b : at;
      trail.push({ a, b: at, pointer: e.pointerId, colour: palette[colour], width, time: performance.now() });
    } else if ((drawing === "rect" || drawing === "arrow") && stroke.points.length) stroke.points[1] = at;
    else stroke.points.push(at);
  }
  schedule();
}
// Contact size cannot distinguish a thumb from a palm. Follow the device's primary pointer.
canvas.onpointerdown = e => {
  const eraser = e.pointerType === "pen" && (e.button === 5 || (e.buttons & 32) !== 0);
  if (!active || !e.isPrimary || pointer != null || (e.button !== 0 && !eraser) || pressed.size) return;
  contactTool = eraser ? "eraser" : tool;
  pointer = e.pointerId;
  canvas.setPointerCapture(pointer);
  if (!["eraser","laser"].includes(contactTool)) {
    stroke = { displayId: display.id, tool, colour: palette[colour], width: tool === "marker" ? width*4 : width, points: [] };
    painted = 0;
  }
  sample(e);
};
canvas.onpointermove = e => {
  if (active && e.isPrimary && (pointer === e.pointerId || (pointer == null && e.pointerType !== "touch" && tool === "laser"))) sample(e);
};
canvas.onpointerleave = () => { if (trail.length) trail.at(-1).pointer = null; };
function finish(commit) {
  if (stroke && commit) {
    stroke.changedAt = Date.now();
    model.add(stroke);
    if (!dirty) drawStroke(committed, stroke);
  }
  if (trail.length) trail.at(-1).pointer = null;
  pointer = stroke = contactTool = null;
  clearPreview = true;
  schedule();
}
canvas.onpointerup = e => { if (pointer === e.pointerId) { sample(e); finish(true); } };
canvas.onpointercancel = e => { if (pointer === e.pointerId) finish(true); };
canvas.onlostpointercapture = e => { if (pointer === e.pointerId) finish(false); };

function button(key, action, parent = nav) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = labels[key];
  b.onpointerdown = e => {
    if (e.button !== 0 || !e.isPrimary || pointer != null || pressed.size) return;
    e.preventDefault();
    b.setPointerCapture(e.pointerId);
    pressed.add(e.pointerId);
    action(e);
  };
  parent.append(b);
  commands.set(key, action);
  return b;
}
function choices(keys, name, change) {
  const group = document.createElement("div");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", labels[name]);
  for (const key of keys) {
    const b = button(key, () => {
      change(key);
      for (const item of group.children) item.setAttribute("aria-pressed", String(item === b));
    }, group);
    b.setAttribute("aria-pressed", String(key === keys[0]));
  }
  nav.append(group);
}
function place(x,y) {
  bar.style.left = Math.max(0, Math.min(innerWidth-bar.offsetWidth, x)) + "px";
  bar.style.top = Math.max(0, Math.min(innerHeight-bar.offsetHeight, y)) + "px";
}
let obstacles = [], moved = false, pending = false;
const hovered = new Set(), pressed = new Set();
bar.addEventListener("pointerenter", e => hovered.add(e.pointerId));
bar.addEventListener("pointerleave", e => { hovered.delete(e.pointerId); if (pending) arrange(); });
bar.addEventListener("lostpointercapture", e => {
  pressed.delete(e.pointerId);
  if (pending) arrange();
});
function moveBar(x, y) {
  moved = true;
  place(x, y);
}

function arrange() {
  if (!active) return;
  pending = !moved && (hovered.size > 0 || pressed.size > 0);
  if (pending) return;
  if (moved) return place(bar.offsetLeft, bar.offsetTop);
  // Try the widest clear column first. Measure wrapped labels at that width.
  const gap = 12;
  const lefts = [gap, ...obstacles.map(r => Math.ceil(r.right + gap))];
  const rights = [innerWidth, ...obstacles.map(r => Math.floor(r.left - gap))];
  const tops = [gap, ...obstacles.map(r => Math.ceil(r.bottom + gap))];
  bar.style.width = "";
  bar.style.maxHeight = "";
  const normalWidth = bar.offsetWidth;
  const columns = lefts.flatMap(x => rights.map(right => ({ x, width: Math.min(normalWidth, right - x) })))
    .filter(c => c.width > 0 && c.x >= 0 && c.x + c.width <= innerWidth)
    .sort((a, b) => b.width - a.width || a.x - b.x);
  let best;
  for (const { x, width } of columns) {
    bar.style.width = width + "px";
    // Chromium keeps the border and padding even when the requested column is narrower.
    if (bar.offsetWidth > width) continue;
    const height = Math.ceil(bar.getBoundingClientRect().height);
    for (const y of tops) {
      let bottom = innerHeight;
      for (const r of obstacles) {
        if (x + width <= r.left || x >= r.right || y >= r.bottom) continue;
        bottom = Math.min(bottom, r.top);
      }
      const room = Math.floor(bottom - y);
      if (room >= height) return place(x, y);
      if (room > 0 && (!best || width * room > best.width * best.room)) best = { x, y, width, room };
    }
  }
  // With very little free space keep the controls reachable by scrolling.
  bar.style.width = best ? best.width + "px" : "";
  bar.style.maxHeight = best ? best.room + "px" : "";
  place(best?.x ?? gap, best?.y ?? gap);
}
window.addEventListener("resize", arrange);

function toolbar(keep) {
  let offset;
  const move = button("move", e => {
    offset = [e.pointerId, e.clientX-bar.offsetLeft, e.clientY-bar.offsetTop];
  });
  move.className = "move"; move.textContent = "✥"; move.setAttribute("aria-label", labels.move); move.title = labels.move;
  move.onpointermove = e => { if (offset?.[0] === e.pointerId) moveBar(e.clientX-offset[1], e.clientY-offset[2]); };
  move.onpointercancel = move.onlostpointercapture = e => { if (offset?.[0] === e.pointerId) offset = null; };
  const directions = [["←",-16,0], ["→",16,0], ["↑",0,-16], ["↓",0,16]];
  for (const [key, dx, dy] of directions) {
    commands.set(key, () => moveBar(bar.offsetLeft+dx, bar.offsetTop+dy));
  }
  choices(["pen","marker","arrow","rect","laser","eraser"], "tool", key => { finish(true); tool = key; });
  choices(Object.keys(palette), "colour", key => { colour = key; });
  choices(["thin","medium","wide"], "width", key => { width = { thin: 3, medium: 6, wide: 10 }[key]; });
  button("undo", () => { model.undo(); dirty = true; schedule(); });
  button("clear", () => window.ink.control("clear"));
  keepButton = button("keep", () => window.ink.control("keep", keepButton.getAttribute("aria-pressed") !== "true"));
  keepButton.setAttribute("aria-pressed", String(keep));
  button("save", () => window.ink.control("save"));
  button("close", () => window.ink.control("close")).title = labels.exitHint;
}
let noticeTimer;
window.ink.listen((event, value) => {
  if (event === "init") {
    ({ display, labels } = value);
    const v = viewport(display, devicePixelRatio);
    for (const surface of [base, canvas]) {
      surface.width = v.width; surface.height = v.height;
      surface.getContext("2d").setTransform(...v.transform);
    }
    toolbar(value.keep);
    document.querySelector("#exit-hint").textContent = labels.exitHint;
    warning.textContent = labels.hidden; warning.hidden = !value.hidden;
    nav.setAttribute("aria-label", labels.draw);
    window.ink.control("mounted");
  } else if (event === "active") {
    active = value; bar.hidden = !active;
    document.body.classList.toggle("active", active);
    arrange();
    if (!active) { pending = false; hovered.clear(); pressed.clear(); trail = []; finish(true); }
  } else if (event === "notice") {
    const notice = document.querySelector("#save-notice");
    const box = bar.getBoundingClientRect();
    notice.textContent = labels[value];
    notice.hidden = false;
    notice.style.width = box.width + "px";
    notice.style.left = box.left + "px";
    const below = box.bottom + 4;
    notice.style.top = (below + notice.offsetHeight <= innerHeight ? below : Math.max(0, box.top - notice.offsetHeight - 4)) + "px";
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 6500);
  } else if (event === "keep") keepButton.setAttribute("aria-pressed", String(value));
  else if (event === "command" && active) commands.get(value)?.();
  else if (event === "obstacles" && JSON.stringify(obstacles) !== JSON.stringify(value)) {
    obstacles = value;
    arrange();
  }
  else if (event === "protected") { warning.hidden = !value; arrange(); }
  else if (event === "clear") { model.clear(); dirty = true; trail = []; finish(false); }
});
window.ink.control("ready");
