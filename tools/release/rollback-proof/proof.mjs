// Throwaway proof for X-24 S14, only for a disposable GitHub Windows runner: real installers, real updates, real clicks.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs"; import http from "node:http"; import path from "node:path";
if (process.env.GITHUB_ACTIONS !== "true" || process.env.RUNNER_OS !== "Windows") throw new Error("only on a disposable GitHub runner");
const FEEDS = path.resolve(process.argv[2]), SHOTS = path.resolve(process.argv[3]), HERE = import.meta.dirname;
fs.mkdirSync(SHOTS, { recursive: true });
const A = "0.9.90", B = "0.9.91", C = "0.9.92";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
async function until(what, f, ms = 120_000) { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch { v = null; } if (v) return v; if (Date.now() > end) throw new Error(`timeout: ${what}`); await sleep(250); } }
// Not spawnSync: the update server below runs in this process and must answer while a click is awaited.
const ps = (script, ...args) => new Promise((done) => {
  const p = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(HERE, script), ...args]); let stdout = "", stderr = "";
  p.stdout.on("data", (d) => { stdout += d; }); p.stderr.on("data", (d) => { stderr += d; }); p.on("close", (status) => done({ status, stdout, stderr }));
});
let shot = 0;
async function click(button, text, seconds = 90) {
  const r = await ps("click.ps1", "-Button", button, "-Text", text, "-Seconds", `${seconds}`, "-Shot", path.join(SHOTS, `${String(++shot).padStart(2, "0")}.png`));
  say(`box with "${text}":`, (r.stdout || r.stderr).trim().replace(/\s*\r?\n\s*/g, " | "));
  if (r.status !== 0) throw new Error(`no button "${button}"`);
}
let feed = "B";
http.createServer((q, s) => {
  const f = path.join(FEEDS, feed, path.basename(decodeURIComponent(new URL(q.url, "http://x").pathname)));
  if (!fs.existsSync(f)) { s.writeHead(404).end(); return; }
  s.writeHead(200, { "Content-Length": fs.statSync(f).size }); if (q.method === "HEAD") s.end(); else fs.createReadStream(f).pipe(s);
}).listen(8099, "127.0.0.1");

const install = path.join(process.env.LOCALAPPDATA, "filow-proof"), exe = path.join(install, "Filow.exe");
const running = () => spawnSync("tasklist", ["/FI", "IMAGENAME eq Filow.exe", "/NH"], { encoding: "utf8" }).stdout.includes("Filow.exe");
const kill = async () => { spawnSync("taskkill", ["/IM", "Filow.exe", "/T", "/F"]); await until("Filow ended", () => !running()); await sleep(1000); };
const start = () => spawn(exe, ["--remote-debugging-port=9333"], { detached: true, stdio: "ignore" }).unref();
const version = () => spawnSync("powershell.exe", ["-NoProfile", "-Command", `(Get-Item '${exe}').VersionInfo.ProductVersion`], { encoding: "utf8" }).stdout.trim().replace(/^(\d+\.\d+\.\d+)\.0$/, "$1");
async function page(expression) {
  const t = await until("the main page", async () => (await (await fetch("http://127.0.0.1:9333/json")).json()).find((x) => x.type === "page" && x.url.startsWith("http://127.0.0.1:4747")), 120_000);
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  const r = await new Promise((ok) => { ws.onmessage = (m) => ok(JSON.parse(m.data)); ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression } })); });
  ws.close(); return r;
}
let profile = "";
const log = () => fs.readFileSync(path.join(profile, "startup.log"), "utf8");
const kept = (f = "") => path.join(profile, "previous-version", f);
const marks = () => log().length;
const after = (mark, text, ms) => until(`log line "${text}"`, () => log().slice(mark).includes(text), ms);
const check = (name, ok) => { say(ok ? "OK  " : "FAIL", name); if (!ok) process.exitCode = 1; };
async function update(to, how) {
  const m = marks(); if (!running()) start();
  await after(m, "main window shown"); await page("window.filow.checkForUpdates()");
  await after(m, `update: downloaded ${to}`, 240_000);
  if (how === "restart now") {
    await click("Restart now", `Filow ${to} is ready.`);
    const r = await ps("wizard.ps1", "-Shots", SHOTS); say("setup window:", (r.stdout || r.stderr).trim().replace(/\s*\r?\n\s*/g, " | "));
    check("the setup window can be clicked through", r.status === 0);
    if (r.status === 0) return;
    spawnSync("powershell.exe", ["-NoProfile", "-Command", "Get-Process | ? { $_.ProcessName -match '^(Filow|installer|Un_)' } | Stop-Process -Force"]);
    await sleep(3000); if (version() !== A) throw new Error("the half install changed Filow");
    return update(to, "at quit");
  }
  await click("Later", `Filow ${to} is ready.`); await sleep(1000);
  say("close Filow"); spawnSync("taskkill", ["/IM", "Filow.exe"]); // asks, does not force
  await until("Filow closed", () => !running(), 60_000);
  await until(`${to} installed silently`, () => version() === to, 240_000);
  await sleep(5000); // the installer ends
  start();
}
try {
  say("install", A);
  const i = spawnSync(path.join(FEEDS, "A", fs.readdirSync(path.join(FEEDS, "A")).find((f) => f.endsWith(".exe"))), ["/S", "/currentuser", `/D=${install}`]);
  check(`${A} installed`, i.status === 0 && version() === A);
  start();
  profile = path.dirname(await until("the profile", () => fs.readdirSync(process.env.APPDATA, { recursive: true }).filter((f) => path.basename(f) === "startup.log").map((f) => path.join(process.env.APPDATA, f))[0]));
  await sleep(4000); await kill();
  fs.writeFileSync(path.join(profile, "settings.json"), JSON.stringify({ welcomeCompleted: true, localAiOffered: true, lang: "en" }));
  fs.writeFileSync(path.join(profile, "script.md"), "# My own talk\n\n- keep me\n");

  say("--- 1. a new version with a file missing");
  await update(B, "restart now");
  let m = marks();
  await click(`Go back to ${A}`, "Filow failed to start", 240);
  check("the box came before the app was loaded", log().includes("startup failed before the app was loaded"));
  await after(m, "main window shown", 240_000);
  check(`${A} is back and runs`, version() === A);
  await sleep(1500);
  check("the kept copy is gone, or only waits for the next start", !fs.existsSync(kept("update.json")));
  check("the talking points stayed", fs.readFileSync(path.join(profile, "script.md"), "utf8").includes("keep me"));
  await kill();

  say("--- 2. a first start that ends without a word, then an error window");
  feed = "C"; m = marks();
  await update(C, "at quit");
  await until("the first start of C is counted", () => JSON.parse(fs.readFileSync(kept("update.json"), "utf8")).starts === 1, 240_000);
  await kill();
  check(`${C} is installed`, version() === C);
  const server = path.join(install, "resources", "app", "apps", "web", "server.js"); check("server file found", fs.existsSync(server)); fs.rmSync(server);
  start();
  await click("Try again", `Filow ${C} did not finish starting last time.`);
  await click(`Go back to ${A}`, "Filow failed to start", 420);
  m = marks();
  await after(m, "main window shown", 240_000);
  check(`${A} is back and runs again`, version() === A);
  await kill();

  say("--- 3. a good update");
  m = marks();
  await update(C, "at quit");
  await after(m, `update: ${C} started well`, 240_000);
  await sleep(1000);
  check(`${C} runs`, version() === C && running());
  check("the kept copy is gone", !fs.existsSync(kept()));
  await kill(); m = marks(); start(); await after(m, "main window shown");
  check("no question at the next start", !log().slice(m).includes("did not finish"));
} catch (err) { say("FAIL", err.message); process.exitCode = 1; await ps("click.ps1", "-Button", "-", "-Text", "-", "-Seconds", "0", "-Shot", path.join(SHOTS, "failed.png")); }
finally {
  if (profile && fs.existsSync(path.join(profile, "startup.log"))) console.log(log().split("\n").filter((l) => /update:|startup failed|main window shown|Filow \d/.test(l)).map((l) => l.slice(0, 200)).join("\n"));
  spawnSync("taskkill", ["/IM", "Filow.exe", "/T", "/F"]);
  process.exit(process.exitCode ?? 0);
}
