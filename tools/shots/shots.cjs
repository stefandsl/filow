// Named view-state pictures (tools/shots/shots-lib.cjs): starts the built web app (next build standalone)
// on a free port, renders each shot offscreen with sample data and a stand-in bridge, saves NAME.png and
// NAME.json ({ shot, theme, lang, width, problems }) in --out, and exits 1 when any shot shows a problem.
// Electron's profile and storage stay in --out and in memory: never the user's AppData or a real Filow.
// Usage: <repo electron.exe> tools/shots/shots.cjs --out DIR [--shot NAME|all] [--theme ...] [--lang ...] [--width PX]
const { app, BrowserWindow, nativeTheme, session } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { RESERVED_PORTS, SHOTS, parseArgs, shotFile, seedStorage, verdict } = require("./shots-lib.cjs");

let opts;
try { opts = parseArgs(process.argv.slice(2)) /* electron.exe, this file, then the options */; } catch (e) { console.error(e.message); process.exit(2); }
const out = path.resolve(opts.out);
const appDir = path.resolve(opts.app || path.join(__dirname, "../../apps/web/.next/standalone/apps/web"));
app.setPath("userData", path.join(out, ".electron-profile"));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch("force-device-scale-factor", "1");

async function freePort() {
  for (;;) {
    const s = net.createServer();
    await new Promise((r) => s.listen(0, "127.0.0.1", r));
    const port = s.address().port;
    await new Promise((r) => s.close(r));
    if (!RESERVED_PORTS.includes(port)) return port;
  }
}

async function startServer() {
  const server = path.join(appDir, "server.js");
  if (!fs.existsSync(server)) throw new Error(`no built app at ${server}: run the web build first`);
  const port = await freePort();
  const child = spawn(process.execPath, [server], {
    cwd: appDir, stdio: "ignore", windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", PORT: String(port), HOSTNAME: "127.0.0.1" },
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error(`the web server stopped (exit ${child.exitCode})`);
    try { if ((await fetch(base + "/okfilow/panel")).ok) return { base, child }; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  child.kill();
  throw new Error("the web server did not start in 30 s");
}

/** Renders one shot; returns the problems it shows. */
async function shoot(base, name, theme, lang) {
  const shot = SHOTS[name];
  nativeTheme.themeSource = theme; // prefers-color-scheme follows the shot's theme
  const seed = Buffer.from(JSON.stringify(seedStorage(name, theme, lang))).toString("base64");
  const win = new BrowserWindow({
    show: false, width: opts.width, height: shot.height || 1400, useContentSize: true,
    webPreferences: {
      offscreen: true, sandbox: false, contextIsolation: false, nodeIntegration: false,
      session: session.fromPartition(`shots-${name}-${theme}-${lang}`), // in memory: nothing kept on disk
      preload: path.join(__dirname, "shots-preload.cjs"), additionalArguments: [`--shots-seed=${seed}`],
    },
  });
  const errors = [];
  win.webContents.on("console-message", (e) => { if (e.level === "error") errors.push(e.message); });
  const file = shotFile(name, theme, lang, opts.width);
  const report = (problems) => {
    fs.writeFileSync(path.join(out, file + ".json"), JSON.stringify({ shot: name, theme, lang, width: opts.width, problems }, null, 2));
    return problems;
  };
  // a page that hangs ends this shot, not the whole run
  const js = (code) => Promise.race([win.webContents.executeJavaScript(code),
    new Promise((_, no) => setTimeout(() => no(new Error("the page did not answer in 10 s")), 10_000))]);
  try {
    win.webContents.setBackgroundThrottling(false);
    await win.loadURL(base + shot.page);
    const ready = JSON.stringify(shot.ready);
    for (let i = 0; i < 100 && !(await js(`!!document.querySelector(${ready})`)); i++) await new Promise((r) => setTimeout(r, 100));
    if (!(await js(`!!document.querySelector(${ready})`))) return report([`${shot.ready} never appeared`, ...errors.map((e) => `page error: ${e}`)]);
    for (const sel of shot.open || []) await js(`document.querySelector(${JSON.stringify(sel)}).open = true`);
    await new Promise((r) => setTimeout(r, 400));
    const clip = JSON.stringify(shot.clip || "body");
    const seen = await js(`(() => {
      const box = document.querySelector(${clip}); box.scrollIntoView({ block: "start" });
      const r = box.getBoundingClientRect();
      // screen-reader text: 1 px, clipped and taken out of the flow on purpose (.okf-sr, .sr-only)
      const sr = (e) => { const c = getComputedStyle(e); return e.clientWidth <= 1 && (c.position === "absolute" || c.position === "fixed"); };
      const cutBy = (e) => { // the element itself or an ancestor inside the box that hides the overflow
        const t = e.getBoundingClientRect();
        for (let a = e; a && a !== box.parentElement; a = a.parentElement) {
          const c = getComputedStyle(a);
          if (c.textOverflow === "ellipsis") return false;
          if (c.overflowX === "visible") continue;
          if (a === e ? e.scrollWidth > e.clientWidth + 1 : Math.max(t.right, t.left + e.scrollWidth) > a.getBoundingClientRect().right + 1) return true; // the text or the box (an inline leaf has scrollWidth 0)
        }
        return false;
      };
      const clipped = [...box.querySelectorAll("*")].filter((e) => e.children.length === 0 && e.textContent.trim() && !sr(e) && cutBy(e)).map((e) => e.textContent.trim().slice(0, 40));
      const outside = [...box.querySelectorAll("*")].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 1 && !sr(e) && (b.left < r.left - 0.5 || b.right > r.right + 0.5); }).map((e) => String(e.className || e.tagName));
      const y = Math.max(0, Math.floor(r.top) - 16), want = Math.ceil(r.height) + 32;
      // tall: the picture would end past the window (a box too high, or one the page cannot scroll to the top)
      return { wide: document.documentElement.scrollWidth > innerWidth, clipped, outside, tall: y + want > innerHeight,
        rect: { x: 0, y, width: innerWidth, height: Math.min(innerHeight - y, want) } };
    })()`);
    const img = await win.webContents.capturePage(shot.clip ? seen.rect : undefined);
    fs.writeFileSync(path.join(out, file + ".png"), img.toPNG());
    return report(verdict({ ...seen, tall: Boolean(shot.clip) && seen.tall, errors })); // a whole-page shot is the window by design
  } catch (e) {
    return report([String(e?.message || e), ...errors.map((x) => `page error: ${x}`)]); // this shot fails; the next ones still run
  } finally {
    win.destroy();
  }
}

// each shot closes its window: the app must not quit when the last one is gone
app.on("window-all-closed", () => {});
app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  let server = null, failed = 0;
  try {
    server = await startServer();
    for (const name of opts.shots) for (const theme of opts.themes) for (const lang of opts.langs) {
      const problems = await shoot(server.base, name, theme, lang);
      const file = shotFile(name, theme, lang, opts.width);
      console.log(problems.length ? `FAIL ${file}: ${problems.join("; ")}` : `ok ${file}`);
      if (problems.length) failed++;
    }
  } catch (e) {
    console.error(e.message);
    failed = failed || 1;
  } finally {
    server?.child.kill();
  }
  app.exit(failed ? 1 : 0);
});
