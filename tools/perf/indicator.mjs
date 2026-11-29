// Windows. From the repository root: node tools/perf/indicator.mjs <QA win-unpacked> <fresh work parent> [--altgr | --disabled | --legacy | --previous]
// Build from the root with npm ci, npm run build, npm run vendor -w apps/desktop, then in apps/desktop:
// npx electron-builder --win --dir --publish never -c.extraMetadata.filowQa=true -c.win.signAndEditExecutable=false
// Compile the pixel sampler from a Visual Studio x64 developer prompt at the root (create tmp first):
// cl /nologo /EHsc /O2 tools/perf/indicator-pixels.cpp /Fotmp/indicator-pixels.obj /Fetmp/indicator-pixels.exe d3d11.lib dxgi.lib user32.lib
// Keep the pointer stationary. Timestamp the first matching composed desktop update using DXGI.
// --previous samples the previous native bars. --legacy samples the original pointer ink. The candidate uses its dim dot over the pre-press pixels.
// --disabled counts overlay renderers before and after a hold with both features off.
// Frame intervals and live capture notifications come from the overlay and panel respectively.
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import { spawn, execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { launchFilow, stopTree, processTable, treeOf } from "../autoloop/e2e/launch.mjs";
import { seedProfile, NO_PUBLIC_LINK } from "../autoloop/e2e/profile.mjs";

const [exe, parent] = process.argv.slice(2);
if (!exe || !parent) throw Error("Supply a QA package directory and a work directory");
fs.mkdirSync(parent, { recursive: true });
const root = fs.mkdtempSync(path.join(path.resolve(parent), "indicator-"));
const disabled = process.argv.includes("--disabled");
const profile = seedProfile(root, { ...NO_PUBLIC_LINK, ollamaWanted: false, practicePending: false,
  dictation: { enabled: false },
  okFilow: { enabled: !disabled, onboarded: true, allowScreenshots: true, color: "#eb3bd7", seeScreen: "off", hotkey: "ctrl+alt", showAlways: false, voice: "off" } }, path.join(root, "profile"));
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
const [web, relay, https, cdp] = await Promise.all(Array.from({ length: 4 }, freePort));
const env = { ...process.env, FILOW_USER_DATA_DIR: profile, FILOW_PORT: String(web), FILOW_SESSION_PORT: String(relay),
  FILOW_HTTPS_PORT: String(https), FILOW_OFFLINE: "1", OLLAMA_URL: "http://127.0.0.1:0", FILOW_QA_NO_GLOBAL_INPUT: "1",
  FILOW_OKF_QA_KEYS: "1", FILOW_OKF_QA_SCREEN: "", FILOW_QA_HEADLESS: "0", TEMP: root, TMP: root };
for (const [key, name] of Object.entries({ USERPROFILE: "home", APPDATA: "roaming", LOCALAPPDATA: "local" })) {
  env[key] = path.join(root, name);
  fs.mkdirSync(env[key]);
}
// A private silent WAV permits Chromium to open only its synthetic microphone.
const wav = Buffer.alloc(44 + 32000);
wav.write("RIFF"); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(32000, 40);
env.FILOW_OKF_FAKE_MIC = path.join(root, "silence.wav");

fs.writeFileSync(env.FILOW_OKF_FAKE_MIC, wav);
const sockets = [];
async function page(route, targetId) {
  for (let attempt = 0; attempt < 3000; attempt++) {
    const targets = await fetch("http://127.0.0.1:" + cdp + "/json/list").then(r => r.json()).catch(() => []);
    const target = targets.find(t => t.url === "http://127.0.0.1:" + web + route && (!targetId || t.id === targetId));
    if (!target) { await sleep(20); continue; }
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    sockets.push(ws);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let id = 0;
    const calls = new Map();
    ws.onmessage = ({ data }) => {
      const reply = JSON.parse(data);
      if (calls.has(reply.id)) { calls.get(reply.id)(reply); calls.delete(reply.id); }
    };
    return async expression => {
      const reply = await new Promise(resolve => {
        calls.set(++id, resolve);
        ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } }));
      });
      if (reply.error || reply.result.exceptionDetails) throw Error(JSON.stringify(reply));
      return reply.result.result.value;
    };
  }
  throw Error("Missing target " + route);
}
const quantile = (xs, q) => [...xs].sort((a,b) => a-b)[Math.ceil(xs.length*q)-1];
env.PSModuleAnalysisCachePath = path.join(root, "ps-module-cache");
const samplerPath = path.resolve(process.env.FILOW_PIXEL_SAMPLER || "tmp/indicator-pixels.exe");
if (!fs.existsSync(samplerPath)) throw Error("Compile indicator-pixels.cpp before running the probe");
const { pid } = await launchFilow({ exeDir: path.resolve(exe), profile, env, args: ["--remote-debugging-port=" + cdp, "--mute-audio"] });
const sampler = spawn(samplerPath, [], { cwd: root, env, windowsHide: true, stdio: ["pipe", "pipe", "inherit"] });
const lines = createInterface({ input: sampler.stdout })[Symbol.asyncIterator]();
async function measure() {
  if ((await lines.next()).value !== "ready") throw Error("Pixel sampler failed");
  const panel = await page("/okfilow/panel");
  let ready = false;
  for (let attempt = 0; attempt < 600 && !ready; attempt++) {
    ready = await panel("Boolean(window.okFilow && document.querySelector('button'))").catch(() => false);
    if (!ready) await sleep(50);
  }
  if (!ready) throw Error("Panel did not hydrate");
  await sleep(1000);
  const ids = treeOf(processTable(), pid);
  const idleMiB = Number(execFileSync("powershell.exe", ["-NoProfile", "-Command",
    "(Get-Process -Id " + ids.join(",") + " | Measure-Object WorkingSet64 -Sum).Sum"], { encoding: "utf8" }).trim()) / 2**20;
  const overlayTargets = async () => (await (await fetch("http://127.0.0.1:" + cdp + "/json/list")).json())
    .filter(t => t.url.endsWith("/okfilow/overlay"));
  if (disabled) {
    const idleOverlays = (await overlayTargets()).length;
    await panel("window.okFilow.qaKey('down','ctrl'); window.okFilow.qaKey('down','alt')");
    await sleep(500);
    await panel("window.okFilow.qaKey('up','alt'); window.okFilow.qaKey('up','ctrl')");
    const afterHold = (await overlayTargets()).length;
    console.log(JSON.stringify({ idleMiB, idleOverlays, afterHold }));
    if (idleOverlays || afterHold) process.exitCode = 1;
    return;
  }
  let monitors;
  const cue = process.argv.includes("--legacy") ? "legacy" : process.argv.includes("--previous") ? "previous" : "dot";
  const latencies = [], frames = [], listeningMs = [];
  // Observe normal panel entry points. Keep the real fake-device capture and
  // recognition path intact, including its existing release and cancellation.
  await panel(`window.pressAudit = { press: [], mic: [], ask: [] };
    window.okFilow.onMode(({mode}) => {
      if (mode === 'listening') window.listeningAt = performance.now();
    });
    window.okFilow.onPress(() => window.pressAudit.press.push(performance.now()));
    const getMic = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (...args) => {
      window.pressAudit.mic.push(performance.now()); return getMic(...args);
    };
    const fetchPanel = window.fetch.bind(window);
    window.fetch = (input, ...args) => {
      if (String(input?.url || input).includes('/api/buddy/ask')) window.pressAudit.ask.push(performance.now());
      return fetchPanel(input, ...args);
    };`);

  for (let i = 0; i < 30; i++) {
    sampler.stdin.write(`2000 ${cue}\n`);
    if ((await lines.next()).value !== "armed") throw Error("Sampler did not arm");
    const down = await panel("window.listeningAt = 0; window.pressAudit = {press:[],mic:[],ask:[]}; window.okFilow.qaKey('down','ctrl'); window.keyTime = performance.now(); window.okFilow.qaKey('down','alt'); window.keyTime");
    const at = Number((await lines.next()).value);
    if (!Number.isFinite(at) || at < (cue === "dot" ? 60 : 1)) throw Error("Missing or premature paint at press " + (i+1));
    latencies.push(at);
    if (!monitors) {
      const route = "/okfilow/overlay";
      await sleep(500); // Allow the first-use overlay routes to load.
      monitors = await Promise.all((await overlayTargets()).map(t => page(route, t.id)));
      if (!monitors.length) throw Error("No first-use overlay loaded");
    }
    // The pointer can cross displays during a hold. Count adjacent visible
    // frames on each overlay, then combine their intervals for this press.
    const samples = await Promise.all(monitors.map(monitor => monitor(`new Promise(resolve => {
      const active = '.okf-buddy--opening:not(.okf-hidden), .okf-buddy--listening:not(.okf-hidden)';
      const intervals = [];
      let last;
      const until = performance.now() + 550;
      function tick(now) {
        if (document.querySelector(active)) {
          if (last !== undefined) intervals.push(now - last);
          last = now;
        } else last = undefined;
        if (performance.now() >= until) resolve(intervals); else requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    })`).catch(() => [])));
    const intervals = samples.flat();
    const listening = await panel("window.listeningAt");
    if (listening > down) listeningMs.push(listening - down);
    frames.push(...intervals);
    const audit = await panel("window.pressAudit");
    if (!audit.press.length || !audit.mic.length || [...audit.press, ...audit.mic].some(t => t-down < 249) || audit.ask.length) {
      throw Error("Unexpected capture or model call order: " + JSON.stringify(audit));
    }
    await panel("window.okFilow.qaKey('down','other'); window.okFilow.qaKey('up','alt'); window.okFilow.qaKey('up','ctrl'); window.okFilow.qaKey('down','escape')");
    console.log("press", i+1, latencies.at(-1));
    await sleep(2300);
  }
  if (!frames.length || listeningMs.length !== latencies.length) throw Error("Missing visible frames or listening state");
  const report = { idleMiB, listeningSamples: listeningMs.length, listeningP50: quantile(listeningMs,.5), latencies, first: latencies[0], tenth: latencies[9], p50: quantile(latencies,.5),
    p95: quantile(latencies,.95), steadyP50: quantile(latencies.slice(1),.5), steadyP95: quantile(latencies.slice(1),.95),
    framesUnder33msPercent: 100 * frames.filter(ms => ms < 33.4).length / frames.length,
    frameIntervals: frames.map(n => Number(n.toFixed(2))), frameP95: Number(quantile(frames,.95).toFixed(2)), maxFrame: Number(Math.max(...frames).toFixed(2)) };
  if (process.argv.includes("--altgr")) {
    // Replay the Windows hook sequence: implicit Ctrl, extended right Alt, character,
    // and releases. Include long modifier-to-character gaps on both layouts.
    report.altGr = {};
    await panel("window.pressAudit = {press:[],mic:[],ask:[]}");
    for (const [layout, chars] of [["Italian", "@#[]{}"], ["Romanian programmers", "ăâîșț€"]]) {
      let falseShows = 0;
      for (let i = 0; i < 24; i++) {
        const key = JSON.stringify(chars[i % chars.length]);
        sampler.stdin.write("480\n");
        if ((await lines.next()).value !== "armed") throw Error("AltGr sampler did not arm");
        await panel(`window.okFilow.qaKey('down','ctrl'); window.okFilow.qaKey('down','altgr');
          new Promise(done => setTimeout(() => {
            window.okFilow.qaKey('down',${key}); window.okFilow.qaKey('up',${key});
            window.okFilow.qaKey('up','altgr'); window.okFilow.qaKey('up','ctrl'); done();
          }, ${[12,32,65,106,135,400][i % 6]}))`);
        if ((await lines.next()).value !== "none") falseShows++;
      }
      report.altGr[layout] = { presses: 24, falseShows };
      if (falseShows) process.exitCode = 1;
    }
    const started = await panel("Object.values(window.pressAudit).map(calls => calls.length)");
    if (started.some(Boolean)) throw Error("AltGr started a capture: " + started);
  }
  fs.writeFileSync(path.join(root,"result.json"), JSON.stringify(report));
  console.log(JSON.stringify({ ...report, frameIntervals: report.frameIntervals.length }));
  if (report.p50 > 80 || report.p95 > 120 || report.frameP95 > 17 || frames.filter(ms => ms < 33.4).length / frames.length < .99) process.exitCode = 1;
}
try {
  await measure();
} finally {
  sampler.stdin.end();
  for (const ws of sockets) ws.close();
  await stopTree(pid);
}
