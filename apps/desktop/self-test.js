// `Filow --self-test=<new folder>`: does this installed copy have all its parts, and do they start?
// For the installer check (tools/release/smoke-windows.ps1) and for a user whose copy misbehaves. It is
// not a test switch: a released build runs it, so it opens nothing a person sees and asks for nothing.
//   - its own new profile inside that folder; the user's settings, keys and models are not read
//   - no window, tray icon, shortcut, keyboard hook, microphone or screen capture
//   - servers on this computer only (no firewall question), Offline on, no model program contacted
// It writes <folder>/result.json and leaves with 0 (all parts work), 1 (a part does not) or 2 (not started).
const fs = require("node:fs");
const path = require("node:path");

const FLAG = "--self-test";
const TIMEOUT_MS = 120_000;
const PART_MS = 20_000;
const SERVER_MS = 60_000; // a slow disk reads the whole server once

/** null: an ordinary start. Otherwise { dir } or { error }; `env` is changed for the run only when it can start. */
function prepare(argv, env) {
  const arg = argv.slice(1).find((a) => a === FLAG || a.startsWith(`${FLAG}=`));
  if (!arg) return null;
  const dir = arg.slice(FLAG.length + 1);
  if (!path.isAbsolute(dir)) return { error: `${FLAG}=<folder> needs a full path` };
  try {
    fs.mkdirSync(dir, { recursive: true });
    if (fs.readdirSync(dir).length) return { error: `${dir} is not empty: the self-test writes only into a new folder` };
  } catch (err) {
    return { error: `${dir} cannot be used: ${err.message}` };
  }
  const ports = [env.FILOW_PORT || "24747", env.FILOW_SESSION_PORT || "24748"];
  // Whatever this computer sets for Filow (another server, another profile) is not what is tested.
  for (const k of Object.keys(env)) if (/^(FILOW|INTELLIPROMPTER)_/.test(k)) delete env[k];
  Object.assign(env, {
    FILOW_USER_DATA_DIR: path.join(dir, "profile"), FILOW_PORT: ports[0], FILOW_SESSION_PORT: ports[1],
    FILOW_OFFLINE: "1", OLLAMA_URL: "http://127.0.0.1:0",
  });
  return { dir };
}

const withTimeout = (promise, ms) => {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer in ${ms / 1000} s`)), ms); })])
    .finally(() => clearTimeout(timer));
};

/**
 * Runs every check, also after one failed, and writes result.json. `checks`: [name, async () => detail];
 * a check fails by throwing; a third entry is its own time limit. What does not fit in `totalMs` fails without
 * running, so there is always a result. Resolves the exit code.
 */
async function runChecks({ dir, info, checks, partMs = PART_MS, totalMs = TIMEOUT_MS, log = () => {} }) {
  const t0 = Date.now();
  const done = [];
  for (const [name, check, ownMs] of checks) {
    const at = Date.now();
    let row;
    const left = t0 + totalMs - at;
    try {
      if (left <= 0) throw new Error(`not run: ${totalMs / 1000} s were over`);
      row = { name, ok: true, detail: String((await withTimeout(Promise.resolve().then(check), Math.min(left, ownMs || partMs))) ?? "") };
    }
    catch (err) { row = { name, ok: false, detail: String((err && err.message) || err).slice(0, 600) }; }
    row.ms = Date.now() - at;
    done.push(row);
    log(`self-test: ${row.ok ? "ok" : "FAILED"} ${name} (${row.ms} ms) ${row.detail}`);
  }
  const ok = done.length > 0 && done.every((c) => c.ok);
  fs.writeFileSync(path.join(dir, "result.json"), JSON.stringify({ ok, ...info, ms: Date.now() - t0, checks: done }, null, 2));
  return ok ? 0 : 1;
}

const unpacked = (file) => file.replace(/([\\/])app\.asar([\\/])/, "$1app.asar.unpacked$2");

/**
 * The worker's own file and the speech library, loaded in a thread from the folder the app starts it from.
 * Windows has an onnxruntime.dll of its own: with ours missing, the library loads that one without a word
 * and works with the wrong version, so the files that were loaded must be the ones next to it.
 */
function speechWorker(script) {
  const { Worker } = require("node:worker_threads");
  const worker = new Worker(`
    const { parentPort, workerData } = require("node:worker_threads");
    const load = require("node:module").createRequire(workerData);
    load(workerData);
    const functions = Object.keys(load("sherpa-onnx-node")).length;
    process.report.excludeNetwork = true;
    const home = require("node:path").dirname(require("node:path").dirname(load.resolve("sherpa-onnx-node")));
    const loaded = process.report.getReport().sharedObjects.map((f) => f.replace(/^[\\\\]{2}[?][\\\\]/, "")).filter((f) => /onnxruntime|sherpa-onnx/i.test(require("node:path").basename(f)));
    parentPort.postMessage({ functions, runtime: loaded.some((f) => /onnxruntime/i.test(f)), strange: loaded.filter((f) => !f.toLowerCase().startsWith(home.toLowerCase())) });
  `, { eval: true, workerData: unpacked(path.join(__dirname, script)) });
  return new Promise((resolve, reject) => {
    worker.once("message", (m) => {
      if (!m.functions) reject(new Error("the speech library is empty"));
      else if (!m.runtime || m.strange.length) reject(new Error(`not Filow's own speech runtime: ${m.strange.join(", ") || "none loaded"}`));
      else resolve(`${m.functions} functions`);
    });
    worker.once("error", reject);
    worker.once("exit", (code) => reject(new Error(`the speech worker stopped (${code})`)));
  }).finally(() => worker.terminate());
}

/** The punctuation process with an empty model folder: it loads its libraries first, then misses config.json. */
function punctuation(fork, dir) {
  const child = fork(unpacked(path.join(__dirname, "truecase-worker.js")));
  return new Promise((resolve, reject) => {
    child.on("message", (m) => (m && m.type === "failed" && /ENOENT.*config\.json/.test(m.error) ? resolve("libraries loaded") : reject(new Error((m && m.error) || "unexpected answer"))));
    child.on("exit", (code) => reject(new Error(`the process stopped (${code})`)));
    child.postMessage({ type: "init", dir });
  }).finally(() => child.kill());
}

/** Starts one of Filow's own programs and waits for `good` in what it prints. */
function program(file, args, good) {
  if (!file) throw new Error("not in this build");
  const child = require("node:child_process").spawn(file, args, { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  let out = "";
  return new Promise((resolve, reject) => {
    const read = (chunk) => { out += chunk; const hit = good.exec(out); if (hit) resolve(hit[0].trim()); };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.stdin.on("error", () => {}); // it may be gone already: "close" says so
    child.once("error", reject);
    child.once("close", (code) => reject(new Error(`stopped (${code}): ${out.slice(-200)}`)));
  }).finally(() => child.kill());
}

/** The parts that are not JavaScript, loaded the way the app loads them. Windows x64 has helpers of its own. */
function partChecks({ fork, dir, platform = process.platform, arch = process.arch }) {
  const checks = [
    ["speech to text", () => speechWorker("stt-worker.js")],
    ["natural voice", () => speechWorker("tts-worker.js")],
    ["punctuation", () => punctuation(fork, dir)],
    ["hold keys", () => {
      const { uIOhook } = require("./uiohook").loadUiohook(); // loaded, never started: no key is seen
      if (typeof uIOhook?.start !== "function") throw new Error("the keyboard library has no start");
      // Without Filow's own build the app goes on with the stock one, which Windows can refuse (uiohook.js).
      if (platform === "win32" && arch === "x64" && !require("./uiohook").nativeDir()) throw new Error("Filow's own keyboard library is missing");
    }],
    ["updater", () => {
      if (typeof require("./vendor/electron-updater").NsisUpdater !== "function") throw new Error("the updater is not complete");
    }],
  ];
  if (platform === "win32") checks.push(["screen names helper", () => program(require("./okfilow-uia").helperPath(), [], /"ready"\s*:\s*true/)]);
  if (platform === "win32" && arch === "x64") checks.push(
    ["dictation helper", () => { if (typeof require("./dictation-target").loadTarget()?.info !== "function") throw new Error("the helper did not load"); }],
    ["cleanup program", () => program(require("./s1-runtime").serverFile(), ["--version"], /version:? .+/)],
  );
  return checks;
}

const PRELOADS = ["preload.js", "okfilow-preload.js", "welcome-preload.js", "about-preload.js", "picker-preload.js", "ink/preload.js"];
const PAGES = ["/home", "/", "/settings", "/settings/local", "/tour", "/day-by-day", "/mirror", "/account",
  "/okfilow/panel", "/okfilow/overlay", "/okfilow/model", "/okfilow/whiteboard"];

/** A window's bridge: Electron says nothing on screen when one does not run, the page just has no app behind it. */
async function bridge(BrowserWindow, file) {
  const win = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, file) } });
  try {
    let failure = null;
    win.webContents.on("preload-error", (_e, _file, error) => { failure = error; });
    await win.loadURL("data:text/html,<title>bridge</title>");
    if (failure) throw failure;
  } finally { win.destroy(); }
}

/** A page of the app server in a window nobody sees: it is served, its files are all there, and it draws something. */
async function page(BrowserWindow, url) {
  const win = new BrowserWindow({ show: false, width: 1280, height: 820, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const wc = win.webContents;
  const problems = [];
  try {
    wc.on("console-message", (e) => { if (e.level === "error" && /^Uncaught|Application error|Content Security Policy/.test(e.message)) problems.push(e.message.slice(0, 200)); });
    wc.on("render-process-gone", (_e, d) => problems.push(`the page stopped (${d.reason})`));
    // Scripts, styles, fonts and pictures only: the app's own questions (/api) have other answers without its window.
    wc.session.webRequest.onCompleted((d) => {
      if (d.webContentsId === wc.id && d.statusCode >= 400 && d.resourceType !== "xhr") problems.push(`${d.statusCode} ${d.url}`);
    });
    await win.loadURL(url);
    await new Promise((r) => setTimeout(r, 400)); // what React does after the first paint
    const drawn = await wc.executeJavaScript("[...document.body.querySelectorAll('*')].filter((e) => !/^(SCRIPT|STYLE|TEMPLATE|LINK|META)$/.test(e.tagName) && !e.hidden).length");
    if (problems.length) throw new Error(problems.slice(0, 4).join(" | "));
    if (!drawn) throw new Error("the page is empty");
    return `${drawn} elements`;
  } finally {
    wc.session.webRequest.onCompleted(null);
    win.destroy();
  }
}

/** No page of the run gets a microphone, the screen or a notification, and nobody is asked. */
function refusePermissions(session) {
  session.setPermissionRequestHandler((_wc, _permission, done) => done(false));
  session.setPermissionCheckHandler(() => false);
}

/** Everything, in order. `start`: starts the app's servers; `answers(url)`: resolves once one answers. */
function allChecks({ BrowserWindow, fork, dir, appUrl, sessionUrl, start, answers }) {
  return [
    ...partChecks({ fork, dir: path.join(dir, "no-model") }),
    ...PRELOADS.map((f) => [`bridge ${f}`, () => bridge(BrowserWindow, f)]),
    ["app server", async () => { await start(); await answers(`${appUrl}/api/stt/status`); }, SERVER_MS],
    ["phone server", () => answers(`${sessionUrl}/health`)],
    ...PAGES.map((p) => [`page ${p}`, () => page(BrowserWindow, appUrl + p)]),
  ];
}

module.exports = { prepare, runChecks, partChecks, allChecks, refusePermissions, PAGES, PRELOADS, TIMEOUT_MS };
