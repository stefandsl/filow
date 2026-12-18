const fs = require("node:fs");
const path = require("node:path");

function applyChanges(env, changes) {
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) delete env[key];
    else env[key] = value;
  }
}

// Keep the latest megabyte and one previous file, even for one large chunk.
function serverLog(dir) {
  const file = path.join(dir, "web-server.log");
  const limit = 1024 * 1024;
  return chunk => {
    let data = Buffer.from(chunk);
    try {
      let size = fs.statSync(file, { throwIfNoEntry: false })?.size || 0;
      while (data.length) {
        if (size >= limit) {
          fs.renameSync(file, file + ".old");
          size = 0;
        }
        const take = Math.min(limit - size, data.length);
        fs.appendFileSync(file, data.subarray(0, take));
        size += take;
        data = data.subarray(take);
      }
    } catch { /* Logging must not stop the app. */ }
  };
}

function createWebServer({ fork, env, token, entry, box, qa, qaSocketLog = "", qaProbeOutbound = "", blockModel, output, log, fatal, timeout = 2000 }) {
  let child, retiring, forceTimer, retry;
  let stopped = false;
  let started = false;
  let id = 0;
  let exits = [];
  let desiredOffline;
  let hasConfirmedStart = false;
  const waiting = new Map();
  const timers = new Map();

  function wait(number) {
    return new Promise((resolve, reject) => waiting.set(number, { resolve, reject }));
  }
  function stop(error = new Error("Web server stopped")) {
    stopped = true;
    clearTimeout(retry);
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    for (const p of waiting.values()) p.reject(error);
    waiting.clear();
    if (child) retire(child);
  }
  function retire(current) {
    if (current !== child || retiring === current) return;
    retiring = current;
    // Next handles SIGTERM. A blocked request cannot hold the old server open forever.
    forceTimer = setTimeout(() => {
      if (current === child && current.pid) {
        try { process.kill(current.pid, "SIGKILL"); } catch { /* already gone */ }
      }
    }, 1000);
    current.kill();
  }
  function send(message, ms) {
    const current = child;
    timers.set(message.id, setTimeout(() => retire(current), ms));
    try { current.postMessage(message); } catch { retire(current); }
  }
  function launch() {
    const snapshot = { ...env };
    if (desiredOffline !== undefined) applyChanges(snapshot, { FILOW_OFFLINE: desiredOffline });
    for (const key of Object.keys(snapshot)) {
      const upper = key.toUpperCase();
      if (upper === "FILOW_DESKTOP_TOKEN") delete snapshot[key];
      if (!qa && (upper === "FILOW_QA_SOCKET_LOG" || upper === "FILOW_QA_PROBE_SERVER_OUTBOUND")) delete snapshot[key];
    }
    const current = fork(snapshot);
    child = current;
    if (output) {
      current.stdout?.on("data", output);
      current.stderr?.on("data", output);
    }
    current.on("message", m => {
      if (current !== child || retiring === current || stopped) return;
      if (m.type === "ack" && timers.has(m.id)) {
        hasConfirmedStart = true;
        // A new child starts with all changes up to its launch id.
        for (const [number, timer] of timers) if (number <= m.id) {
          clearTimeout(timer);
          timers.delete(number);
        }
        for (const [number, p] of waiting) if (number <= m.id) {
          waiting.delete(number);
          p.resolve();
        }
      } else if (m.type === "perf") log(String(m.line).slice(0, 600));
      else if (m.type === "plan") {
        if (["ollama", "openrouter"].includes(m.provider)) {
          env.GENERATE_PROVIDER = m.provider;
          if (typeof m.model === "string") env.GENERATE_LOCAL_MODEL = m.model;
        }
      } else if (m.type === "secret" && ["encrypt", "decrypt", "available"].includes(m.op)) {
        let reply;
        try { reply = { value: box[m.op](m.value) }; } catch { reply = { failed: true }; }
        current.postMessage({ type: "secretReply", id: m.id, ...reply });
      }
    });
    current.once("exit", code => {
      clearTimeout(forceTimer);
      retiring = null;
      child = null;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      if (stopped) return;
      log("web server exited with code " + code);
      exits = exits.filter(t => Date.now() - t < 60000);
      if (exits.length >= 3) {
        fail(new Error("Web server stopped repeatedly"));
        return;
      }
      exits.push(Date.now());
      retry = setTimeout(() => {
        try { launch(); } catch { fail(new Error("Web server could not restart")); }
      }, 200 * 2 ** (exits.length - 1));
    });
    send({
      type: "start", id: ++id, token, entry, qa: Boolean(qa),
      qaSocketLog: qa ? String(qaSocketLog || "") : "",
      qaProbeOutbound: qa ? String(qaProbeOutbound || "") : "",
      blockModel,
    }, 15000);
  }
  function fail(error) {
    stop(error);
    if (hasConfirmedStart) fatal(error);
  }
  function start() {
    started = true;
    launch();
    return wait(id);
  }
  function change(changes) {
    if (stopped) return Promise.reject(new Error("Web server stopped"));
    if (!started) {
      applyChanges(env, changes);
      return Promise.resolve();
    }
    const { FILOW_OFFLINE: offline, ...other } = changes;
    applyChanges(env, other);
    if (offline !== undefined) desiredOffline = offline;
    const number = ++id;
    const applied = wait(number);
    if (child && child !== retiring) send({ type: "env", id: number, changes }, timeout);
    return applied.then(() => {
      if (offline !== undefined) applyChanges(env, { FILOW_OFFLINE: offline });
    });
  }
  return { start, stop, change };
}

function shouldReloadFailedLoad({ appUrl, errorCode, validatedURL, isMainFrame, quitting, destroyed }) {
  if (quitting || destroyed || isMainFrame === false) return false;
  if (typeof errorCode !== "number" || errorCode >= 0 || errorCode === -3 || errorCode === -20) return false;
  try {
    const target = new URL(validatedURL);
    const app = new URL(appUrl);
    return target.protocol === app.protocol && target.origin === app.origin;
  } catch {
    return false;
  }
}

// A window that navigates or reloads while the web child is restarting lands on a blank error page.
// Wait for the server to answer again and reload the failed app URL, bounded to 3 retries a minute.
function reloadOnLoadFailure(win, name, { appUrl, waitFor, isQuitting = () => false, log = () => {}, now = () => Date.now() }) {
  const recent = [];
  let waiting = false;
  let pendingUrl = null;
  let generation = 0;
  let activeGen = 0;

  win.webContents.on("did-start-navigation", (_e, url, inPage, isMainFrame) => {
    if (isMainFrame !== false && !inPage && url && !String(url).startsWith("chrome-error://")) generation++;
  });
  win.webContents.on("did-fail-load", (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!shouldReloadFailedLoad({
      appUrl, errorCode, validatedURL, isMainFrame,
      quitting: isQuitting(), destroyed: win.isDestroyed(),
    })) return;
    pendingUrl = validatedURL;
    activeGen = ++generation;
    if (waiting) return;
    const t = now();
    while (recent.length && t - recent[0] > 60_000) recent.shift();
    if (recent.length >= 3) {
      pendingUrl = null;
      return log(`LOAD ${name}: ${errorDescription || errorCode} again, not reloading (3 reloads in a minute)`);
    }
    recent.push(t);
    waiting = true;
    log(`LOAD ${name}: ${errorDescription || errorCode}, waiting for server`);
    Promise.resolve(waitFor()).then(() => {
      waiting = false;
      if (isQuitting() || win.isDestroyed() || activeGen !== generation || !pendingUrl) return;
      const target = pendingUrl;
      pendingUrl = null;
      Promise.resolve(win.loadURL(target)).catch(() => {});
    }, () => {
      waiting = false;
      pendingUrl = null;
      log(`LOAD ${name}: server did not answer, not reloading`);
    });
  });
}

module.exports = { createWebServer, applyChanges, serverLog, shouldReloadFailedLoad, reloadOnLoadFailure };
