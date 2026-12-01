"use strict";
const path = require("node:path");
const labels = ["tool","width","colour","draw","pen","marker","arrow","rect","laser","eraser","undo","clear","red","blue","green","yellow","black","thin","medium","wide","keep","close","move","hidden","exitHint","controls","save","saved","savedBlack","saveOff","saveFailed","saveToolbar","saveFolder","saveDenied","saveFull"];

// The main process owns mouse capture. A renderer may request release, never acquisition.
function createInk({ BrowserWindow, screen, powerMonitor, ipcMain, app, savePicture, hidden, text, showWindow, obstacles = () => [], logLine = () => {}, changed = () => {} }) {
  const layers = new Map(), listeners = [];
  let active = false, keep = false, capturing = 0, saving = false;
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
      if (discard || !keep || !layer.mounted) {
        layers.delete(id);
        w.destroy();
      } else send(layer, "active", false);
    }
    if (wasActive) changed();
  }
  function refreshPlacement() {
    if (active) for (const layer of layers.values()) send(layer, "obstacles", obstacles(layer.display));
  }
  function activate(layer) {
    if (!active || !layer.mounted) return;
    const w = layer.win;
    send(layer, "obstacles", obstacles(layer.display));
    send(layer, "active", true);
    if (!showWindow(w, "screen ink", true)) return;
    w.setIgnoreMouseEvents(Boolean(layer.pictureCapture));
    w.setBounds(layer.display.bounds);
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
    w.setContentProtection(capturing > 0 || hidden());
    const fail = () => { if (layers.get(display.id) === layer) stop(true); };
    w.on("closed", fail);
    w.on("unresponsive", fail);
    w.webContents.on("render-process-gone", fail);
    w.webContents.on("will-navigate", event => event.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    w.webContents.on("did-start-loading", () => { if (layer.ready) fail(); });
    w.loadFile(path.join(__dirname, "index.html")).catch(fail);
  }
  function toggle() {
    if (active) return stop();
    active = true;
    try {
      for (const display of screen.getAllDisplays()) {
        const layer = layers.get(display.id);
        if (layer) activate(layer);
        else open(display);
      }
      changed();
    } catch { stop(true); }
  }
  function protection() {
    for (const layer of layers.values()) {
      layer.win.setContentProtection(capturing > 0 || hidden());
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
    else if (action === "save" && layer.mounted && !saving) {
      saving = true;
      savePicture(layer.display, layer.win, capturing => {
        layer.pictureCapture = capturing;
        if (!layer.win.isDestroyed()) layer.win.setIgnoreMouseEvents(capturing || !active);
      })
        .then(key => send(layer, "notice", key), error => {
          const reason = { ETOOLBAR: "saveToolbar", ECAPTUREOFF: "saveOff", ENOENT: "saveFolder", ENOTDIR: "saveFolder", EACCES: "saveDenied",
            EPERM: "saveDenied", EROFS: "saveDenied", ENOSPC: "saveFull", EDQUOT: "saveFull" };
          send(layer, "notice", reason[error?.code] ?? "saveFailed");
        })
        .finally(() => { saving = false; });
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
  for (const event of ["display-added","display-removed"]) listen(screen, event, reset);
  listen(screen, "display-metrics-changed", (_, display, metrics) => {
    const previous = layers.get(display.id)?.display;
    if (!previous) return;
    const resized = metrics.includes("bounds") && ["x","y","width","height"].some(key => display.bounds[key] !== previous.bounds[key]);
    if (resized || (metrics.includes("scaleFactor") && display.scaleFactor !== previous.scaleFactor)) reset();
  });
  for (const event of ["suspend","lock-screen"]) listen(powerMonitor, event, reset);
  listen(app, "before-quit", reset);
  // The keyboard menu operates the same toolbar controls without activating a display window.
  function menu() {
    const group = (layer, name, choices) => ({ label: text(name), submenu: choices.map(key => ({
      label: text(key), click: () => send(layer, "command", key),
    })) });
    const commands = layer => [
      group(layer, "tool", ["pen","marker","arrow","rect","laser","eraser"]),
      group(layer, "colour", ["red","blue","green","yellow","black"]),
      group(layer, "width", ["thin","medium","wide"]),
      { label: text("move"), submenu: ["←","→","↑","↓"].map(key => ({
        label: key, click: () => send(layer, "command", key),
      })) },
      ...["undo","clear","keep","save","close"].map(key => ({
        label: text(key), click: () => send(layer, "command", key),
      })),
    ];
    if (!active || !layers.size) return [];
    const submenu = layers.size === 1 ? commands(layers.values().next().value) :
      [...layers.values()].map(layer => ({ label: layer.display.label || String(layer.display.id), submenu: commands(layer) }));
    return [{ label: text("controls"), submenu }];
  }
  function raise() {
    if (active) for (const {win, mounted} of layers.values()) if (mounted && win.isVisible()) win.moveTop();
  }
  async function snapshot({ previous, started }) {
    const mounted = [...layers.values()].filter(layer => layer.mounted);
    if (!mounted.length) return [];
    let timer;
    try {
      const reads = mounted.map(layer => layer.win.webContents.executeJavaScript("window.snapshotInk()"));
      const snapshots = await Promise.race([Promise.all(reads), new Promise((_, reject) => {
        timer = setTimeout(reject, 150);
      })]);
      const strokes = snapshots.flat().filter(s => s.changedAt > previous && s.changedAt <= started
        && s.tool !== "laser" && s.points.length);
      return strokes.some(s => started - s.changedAt <= 60_000) ? strokes : [];
    } catch {
      logLine("okfilow: question marks present=false count=0");
      return [];
    } finally { clearTimeout(timer); }
  }
  async function withoutLayer(capture) {
    capturing++;
    try {
      for (const {win} of layers.values()) win.setContentProtection(true);
      return await capture();
    } finally {
      capturing--;
      for (const {win} of layers.values()) win.setContentProtection(capturing > 0 || hidden());
    }
  }
  return { toggle, menu, raise, refreshPlacement, protection, snapshot, withoutLayer, active: () => active, stop: () => stop(),
    setEnabled(enabled) { if (!enabled && active) stop(); },
    dispose() { reset(); for (const remove of listeners) remove(); } };
}
module.exports = { createInk, labels };
