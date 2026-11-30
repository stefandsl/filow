"use strict";
const path = require("node:path");
const labels = ["tool","width","colour","draw","pen","marker","arrow","rect","laser","eraser","undo","clear","red","blue","green","yellow","black","thin","medium","wide","keep","close","move","hidden"];

// The main process owns mouse capture. A renderer may request release, never acquisition.
function createInk({ BrowserWindow, screen, powerMonitor, ipcMain, app, hidden, text, showWindow, focus = true, changed = () => {} }) {
  const layers = new Map(), listeners = [];
  let active = false, keep = false;
  function listen(source, event, fn) {
    source.on(event, fn);
    listeners.push(() => source.removeListener(event, fn));
  }
  function send(layer, event, value) {
    if (layer.ready && !layer.win.isDestroyed()) layer.win.webContents.send("ink:" + event, value);
  }
  function stop(discard = false) {
    const wasActive = active;
    active = false;
    for (const [id, layer] of Array.from(layers)) {
      const w = layer.win;
      if (w.isDestroyed()) { layers.delete(id); continue; }
      w.setIgnoreMouseEvents(true);
      w.setFocusable(false);
      if (discard || !keep || !layer.mounted) {
        layers.delete(id);
        w.destroy();
      } else send(layer, "active", false);
    }
    if (wasActive) changed();
  }
  function activate(layer) {
    if (!active || !layer.mounted) return;
    const w = layer.win;
    w.setFocusable(true);
    send(layer, "active", true);
    if (!showWindow(w, "screen ink", true)) return;
    w.setIgnoreMouseEvents(false);
    if (focus && screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id === layer.display.id) w.focus();
  }
  function open(display) {
    const w = new BrowserWindow({ ...display.bounds, transparent: true, frame: false, thickFrame: false,
      resizable: false, movable: false, focusable: false, hasShadow: false, skipTaskbar: true,
      enableLargerThanScreen: true, show: false, backgroundColor: "#00000000", title: text("draw"),
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false,
        preload: path.join(__dirname, "preload.js"), backgroundThrottling: false } });
    const layer = { win: w, display, ready: false, mounted: false };
    layers.set(display.id, layer);
    w.setIgnoreMouseEvents(true);
    w.setAlwaysOnTop(true, "screen-saver");
    w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    w.setContentProtection(hidden());
    const fail = () => { if (layers.get(display.id) === layer) stop(true); };
    w.on("closed", fail);
    w.on("unresponsive", fail);
    w.webContents.on("render-process-gone", fail);
    w.webContents.on("will-navigate", event => event.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    w.webContents.on("did-start-loading", () => { if (layer.ready) fail(); });
    w.webContents.on("before-input-event", (event, key) => {
      if (active && key.type === "keyDown" && key.key === "Escape") { event.preventDefault(); stop(); }
    });
    w.loadFile(path.join(__dirname, "index.html")).catch(fail);
  }
  function toggle() {
    if (active) return stop();
    active = true;
    changed();
    try {
      for (const display of screen.getAllDisplays()) {
        const layer = layers.get(display.id);
        if (layer) activate(layer);
        else open(display);
      }
    } catch { stop(true); }
  }
  function protection() {
    for (const layer of layers.values()) {
      layer.win.setContentProtection(hidden());
      send(layer, "protected", hidden());
    }
  }
  listen(ipcMain, "ink:control", (event, action, value) => {
    const layer = [...layers.values()].find(l => l.win.webContents === event.sender);
    if (!layer || event.senderFrame !== event.sender.mainFrame || !active) return;
    if (action === "ready" && !layer.ready) {
      layer.ready = true;
      send(layer, "init", { display: layer.display, hidden: hidden(), keep,
        labels: Object.fromEntries(labels.map(key => [key, text(key)])) });
    } else if (action === "mounted" && layer.ready && !layer.mounted) {
      layer.mounted = true;
      activate(layer);
    }
    else if (action === "close") stop();
    else if (action === "keep" && typeof value === "boolean") {
      keep = value;
      for (const l of layers.values()) send(l, "keep", keep);
    } else if (action === "clear") {
      for (const l of layers.values()) send(l, "clear");
    }
  });
  const reset = () => stop(true);
  for (const event of ["display-added","display-removed","display-metrics-changed"]) listen(screen, event, reset);
  for (const event of ["suspend","lock-screen"]) listen(powerMonitor, event, reset);
  listen(app, "before-quit", reset);
  return { toggle, protection, active: () => active, stop: () => stop(),
    dispose() { reset(); for (const remove of listeners) remove(); } };
}
module.exports = { createInk, labels };
