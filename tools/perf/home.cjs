// Run with Node from the repo root. The child runs the built app in its real desktop shell.
const fs = require("node:fs");
const path = require("node:path");
const { gzipSync } = require("node:zlib");
const { spawnSync } = require("node:child_process");
const { setTimeout: sleep } = require("node:timers/promises");
const { testLaunchEnv } = require("../autoloop/e2e/test-launch.cjs");

const [arm, rootArg = ".", mode = "--launch"] = process.argv.slice(2);
if (!["--baseline", "--home"].includes(arm) || !["--launch", "--sample"].includes(mode)) {
  throw Error("Usage: node tools/perf/home.cjs --baseline|--home [built checkout] [--launch|--sample]");
}
const root = path.resolve(rootArg);
const route = arm === "--baseline" ? "/" : "/home";
const percentile = (values, p) => [...values].sort((a,b) => a-b)[Math.ceil(p * values.length)-1];

async function launch() {
  const temp = path.resolve("tmp", "home-perf");
  fs.mkdirSync(temp, { recursive: true });
  const dir = fs.mkdtempSync(path.join(temp, "sample-"));
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(FILOW_|INTELLIPROMPTER_|OLLAMA_|ELECTRON_|OPENROUTER_|OPENAI_|ELEVENLABS_)/i.test(key)) delete env[key];
  }
  for (const key of ["TEMP","TMP","USERPROFILE","APPDATA","LOCALAPPDATA"]) {
    env[key] = path.join(dir, key);
    fs.mkdirSync(env[key]);
  }
  const profile = path.join(dir, "profile");
  fs.mkdirSync(profile);
  fs.writeFileSync(path.join(profile,".env"), "");
  const { seedProfile, NO_PUBLIC_LINK } = await import("../autoloop/e2e/profile.mjs");
  seedProfile(root, { ...NO_PUBLIC_LINK, lang: "en" }, profile);
  Object.assign(env, { FILOW_USER_DATA_DIR:profile, FILOW_PORT:"4970", FILOW_SESSION_PORT:"4971",
    FILOW_HTTPS_PORT:"4972", FILOW_QA_NO_GLOBAL_INPUT:"1", FILOW_OFFLINE:"1" });
  for (const port of [4970,4971,4972]) {
    const socket = require("node:net").createServer();
    await new Promise((resolve,reject) => socket.once("error",reject).listen(port, "127.0.0.1", resolve));
    await new Promise(resolve => socket.close(resolve));
  }
  const exe = require(require.resolve("electron", { paths:[root] }));
  const child = spawnSync(exe,[__filename, arm,root,mode], { env:testLaunchEnv(env), stdio:"inherit" });
  if (child.error) throw child.error;
  const report = path.join(profile, "home-perf.json");
  if (child.status !== 0 || !fs.existsSync(report)) throw Error("No successful sample: "+profile);
  console.log(fs.readFileSync(report,"utf8"));
}

async function probe() {
  const { app, dialog, shell } = require("electron");
  // Unattended failures should leave a diagnostic and terminate.
  dialog.showMessageBoxSync = (...args) => { console.error(args.at(-1).message); app.exit(1); return -1; };
  shell.openExternal = async () => { throw Error("Unexpected external navigation"); };
  const profile = process.env.FILOW_USER_DATA_DIR;
  const origin = "http://127.0.0.1:"+process.env.FILOW_PORT;
  async function measure(win, shown) {
    const wc = win.webContents;
    const evaluate = code => wc.executeJavaScript(code);
    const clickAt = point => {
      wc.sendInputEvent({ type: "mouseDown", button: "left", clickCount: 1, ...point });
      wc.sendInputEvent({ type: "mouseUp", button: "left", clickCount: 1, ...point });
    };
    const click = async (selector) => {
      const point = await evaluate(`(async () => {
        const find = () => document.querySelector(${JSON.stringify(selector)});
        while (!find()?.getClientRects().length) await new Promise(requestAnimationFrame);
        const el = find();
        const r = el.getBoundingClientRect();
        return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};
      })()`);
      clickAt(point);
    };
    const selector = arm === "--baseline" ? 'a.settings-link' : '[data-hydrated] [data-home-entry="settings"]';
    if (mode === "--launch") {
      await click(selector);
      if (arm === "--home") await click('[href="/settings"]');
      for (;;) {
        if (await evaluate('location.pathname==="/settings" && !!document.querySelector("main.easy-main")?.getClientRects().length').catch(()=>false)) break;
        await sleep(8);
      }
      return {showToSettingsMs:performance.now()-shown};
    }
    await evaluate(`window.sampleDelay=[]; window.sampleFrames=[]; window.sampleLong=[];
      new PerformanceObserver(list=>sampleLong.push(...list.getEntries().map(e=>e.duration)))
        .observe({type:"longtask"});
      window.addEventListener("pointerdown",e=>sampleDelay.push(performance.now()-e.timeStamp),true);
      window.addEventListener("click",e=>{e.preventDefault();e.stopImmediatePropagation()},true);
      requestAnimationFrame(function next(t){sampleFrames.push(t);requestAnimationFrame(next)});`);
    const targets = await evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(arm === "--baseline" ? "header a,header button" : "nav button")})).filter(e=>e.getClientRects().length).map(e=>{
      const r=e.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}
    })`);
    if (targets.length < 2) throw Error("Missing sweep targets");
    for (let i=0;i<100;i++) {
      const point = targets[Math.floor(i / 3) % targets.length];
      wc.sendInputEvent({ type: "mouseMove", ...point });
      clickAt(point);
      await sleep(100);
    }
    const data = await evaluate(`({delay:sampleDelay,frames:sampleFrames.slice(1).map((v,i)=>v-sampleFrames[i]),long:sampleLong,
      urls:performance.getEntriesByType("resource").map(e=>new URL(e.name).pathname)})`);
    if (data.delay.length !== 100 || data.frames.length < 100) throw Error("Incomplete input/frame sample");
    const sizes = {js:0, css:0};
    for (const url of new Set(data.urls)) {
      if (!url.startsWith("/_next/static/") || !/\.(js|css)$/.test(url)) continue;
      const file = path.join(root,"apps/web/.next/standalone/apps/web/.next",decodeURIComponent(url.slice(7)));
      sizes[path.extname(file).slice(1)] += gzipSync(fs.readFileSync(file),{level:9}).length;
    }
    return {inputP95Ms:percentile(data.delay,.95), frameP95Ms:percentile(data.frames,.95),
      slowFrames:data.frames.filter(n=>n>=33.4).length,frames:data.frames.length,longTasks:data.long.length,
      workingSetKiB:app.getAppMetrics().find(m=>m.pid===wc.getOSProcessId()).memory.workingSetSize,gzipBytes:sizes};
  }
  const fail = err => { console.error(err); app.exit(1); };
  setTimeout(()=>fail(Error("Window, action or destination timed out")),60000);
  app.on("browser-window-created",(_,win)=>win.once("show",()=>{
    const shown = performance.now();
    if (win.webContents.getURL() !== origin+route) return;
    measure(win,shown).then(metrics=>{
      fs.writeFileSync(path.join(profile,"home-perf.json"),JSON.stringify({arm, mode, electron: process.versions.electron, windowSize: win.getSize(),
        build: fs.readFileSync(path.join(root,"apps/web/.next/standalone/apps/web/.next/BUILD_ID"),"utf8").trim(), ...metrics}));
      app.exit(0);
    }).catch(fail);
  }));
  require(path.join(root,"apps/desktop/main.js"));
}
(process.versions.electron ? probe() : launch()).catch(err=>{ console.error(err);process.exit(1); });
