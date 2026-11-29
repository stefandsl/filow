// Windows, from the repo root, with Python Playwright installed:
// node tools/autoloop/e2e/home.cjs <QA Filow.exe> <new output directory> [first exercise ...]
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { once } = require("node:events");
const { execFile, execFileSync, spawnSync } = require("node:child_process");
const { spawnTestApp } = require("./test-launch.cjs");

const [executable, output, ...requested] = process.argv.slice(2);
if (!executable || !output || fs.existsSync(output)) throw Error("Supply a QA executable and a new output directory");
const dir = path.resolve(output);
const shots = path.join(dir, "app-shots");
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/^(FILOW_|INTELLIPROMPTER_|OLLAMA_|ELECTRON_|OPENAI_|ELEVENLABS_|OPENROUTER_)/i.test(key)) delete env[key];
}
for (const [key, subdir] of Object.entries({
  USERPROFILE: "user", APPDATA: "user/AppData/Roaming", LOCALAPPDATA: "user/AppData/Local",
  TEMP: "temp", TMP: "temp", FILOW_USER_DATA_DIR: "profile",
})) {
  env[key] = path.join(dir, subdir);
  fs.mkdirSync(env[key], { recursive: true });
}
fs.mkdirSync(path.join(env.USERPROFILE, "Documents"));
fs.mkdirSync(shots);
Object.assign(env, { FILOW_PORT: "5192", FILOW_SESSION_PORT: "5193", FILOW_HTTPS_PORT: "5194",
  FILOW_QA_NO_GLOBAL_INPUT: "1", FILOW_OFFLINE: "1", PYTHONIOENCODING: "utf-8", PYTHONDONTWRITEBYTECODE: "1" });

function silentMicrophone() {
  const wav = Buffer.alloc(32044);
  wav.write("RIFF"); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(wav.length - 44, 40);
  const file = path.join(dir, "silence.wav");
  fs.writeFileSync(file, wav);
  return file;
}

async function launch(mode) {
  for (const port of [5192, 5193, 5194, 9391]) {
    const server = net.createServer().listen(port, "127.0.0.1");
    await once(server, "listening");
    await new Promise(resolve => server.close(resolve));
  }
  const launchEnv = { ...env };
  if (mode === "offline" || mode === "take") Object.assign(launchEnv, { FILOW_OFFLINE: "", OPENROUTER_API_KEY: "fixture" });
  if (mode === "take") launchEnv.FILOW_OKF_FAKE_MIC = silentMicrophone();
  if (mode === "screen") launchEnv.FILOW_OKF_QA_KEYS = "1";
  if (mode === "slideshow") {
    const fixture = path.join(dir, "slideshow");
    fs.mkdirSync(fixture);
    const compiler = path.join(env.SystemRoot, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
    execFileSync(compiler, ["/nologo", "/out:" + path.join(fixture, "powershell.exe"), path.join(__dirname, "home-slideshow.cs")], { env });
    const pathKey = Object.keys(env).find(key => key.toLowerCase() === "path");
    launchEnv[pathKey] = fixture + path.delimiter + env[pathKey];
  }
  const out = fs.openSync(path.join(dir, "app-out.log"), "a");
  const err = fs.openSync(path.join(dir, "app-err.log"), "a");
  const child = spawnTestApp(path.resolve(executable), ["--remote-debugging-port=9391",
    "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"], { env: launchEnv, stdio: ["ignore", out, err] });
  fs.closeSync(out);
  fs.closeSync(err);
  await once(child, "spawn");
  try {
    const check = execFile("python", [path.join(__dirname, "home-check.py"), mode, shots, String(child.pid)], { env, timeout: 300000 });
    check.stdout.pipe(process.stdout);
    check.stderr.pipe(process.stderr);
    const [status] = await once(check, "exit");
    if (status !== 0) throw Error("Packaged Home check failed during " + mode);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
      await exited;
    }
  }
}

(async () => {
  if (requested.length && requested[0] !== "first") {
    const { seedProfile, NO_PUBLIC_LINK } = await import("./profile.mjs");
    seedProfile(process.cwd(), { ...NO_PUBLIC_LINK, lang: "en" }, env.FILOW_USER_DATA_DIR);
  }
  const modes = ["first", "exercise", "layout", "pair", "prepared", "screen", "slideshow", "media", "actionfocus", "take", "offline"];
  for (const mode of requested.length ? requested : modes) {
    if (!modes.includes(mode)) throw Error("Unknown Home check " + mode);
    await launch(mode);
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
