import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as i18n from "../../packages/core/src/i18n";

const require = createRequire(import.meta.url);
const { createRollback, startInstaller, programVersion, cachedInstaller } = require("./update-rollback.js");
const { createUpdaterGuard } = require("./updater-policy.js");
const roots: string[] = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

/** A stand-in for an installer: Windows keeps the version as UTF-16 text with zeros after the name. */
const program = (version: string) => Buffer.concat([Buffer.alloc(5000, 7), Buffer.from(`ProductVersion\0\0${version}\0`, "utf16le"), Buffer.alloc(3000, 9)]);
function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "filow-rollback-"));
  roots.push(root);
  const cacheFile = path.join(root, "installer.exe"), dir = path.join(root, "previous-version"), logs: string[] = [], runs: unknown[] = [];
  fs.writeFileSync(cacheFile, program("1.0.0"));
  const at = (version: string, ok = true, waits = {}) => createRollback({ ...waits, dir, cacheFile, version, logLine: (l: string) => logs.push(l), run: async (f: string, a: string[]) => { runs.push([path.basename(f), fs.readFileSync(f).equals(program("1.0.0")), a]); return ok; } });
  return { root, cacheFile, dir, logs, runs, at };
}

describe("going back after an update", () => {
  it("keeps the installer of the running version, and offers it only to the new version", async () => {
    const s = setup();
    expect(await s.at("1.0.0").keep("1.1.0")).toBe(true);
    fs.writeFileSync(s.cacheFile, program("1.1.0")); // the new installer writes over the updater's copy
    expect(s.at("1.0.0").previous()).toBe("");
    expect(s.at("1.1.0").previous()).toBe("1.0.0");
    expect(await s.at("1.1.0").goBack()).toBe(true);
    expect(s.runs).toEqual([["installer.exe", true, ["--updated", "/S", "--force-run"]]]);
  });

  it("offers it at the second start when the first did not finish, not at the first one", async () => {
    const s = setup();
    await s.at("1.0.0").keep("1.1.0");
    expect(s.at("1.1.0").started()).toBe("");
    expect(s.at("1.1.0").started()).toBe("1.0.0");
    expect(s.at("1.1.0").started()).toBe("1.0.0");
  });

  it("is over after a good start, after going back, and when the update was never installed", async () => {
    const s = setup();
    await s.at("1.0.0").keep("1.1.0");
    s.at("1.1.0").started();
    s.at("1.1.0").good();
    expect([fs.existsSync(s.dir), s.at("1.1.0").started(), await s.at("1.1.0").goBack()]).toEqual([false, "", false]);
    await s.at("1.0.0").keep("1.1.0");
    expect(s.at("1.0.0").started()).toBe("");
    expect(fs.existsSync(s.dir)).toBe(false);
  });

  it("stays when the old version quits to install the update, which looks like a good start", async () => {
    const s = setup();
    const old = s.at("1.0.0");
    await old.keep("1.1.0");
    old.good(); // before-quit, and the timer of a Filow opened seconds ago
    old.closedEarly();
    expect(s.at("1.1.0").previous()).toBe("1.0.0");
    expect(await s.at("1.1.0").goBack()).toBe(true);
  });

  it("does not count a start the user ended", async () => {
    const s = setup();
    await s.at("1.0.0").keep("1.1.0");
    s.at("1.1.0").started();
    s.at("1.1.0").closedEarly();
    expect(s.at("1.1.0").started()).toBe("");
    expect(s.at("1.1.0").started()).toBe("1.0.0");
  });

  it("removes a copy that was still in use when it had to go", async () => {
    const s = setup();
    await s.at("1.0.0").keep("1.1.0");
    fs.rmSync(path.join(s.dir, "update.json"));
    expect(s.at("1.0.0").started()).toBe("");
    expect(fs.existsSync(s.dir)).toBe(false);
  });

  it("never keeps the installer of another version, and never stops the update", async () => {
    const s = setup();
    expect(await s.at("0.9.0").keep("1.1.0")).toBe(false);
    fs.rmSync(s.cacheFile);
    expect(await s.at("1.0.0").keep("1.1.0")).toBe(false);
    fs.mkdirSync(s.cacheFile); // not readable as a file
    expect(await s.at("1.0.0").keep("1.1.0")).toBe(false);
    expect(fs.existsSync(s.dir)).toBe(false);
  });

  it("runs nothing that changed since, and says so when the installer does not start", async () => {
    const s = setup();
    await s.at("1.0.0").keep("1.1.0");
    expect(await s.at("1.1.0", false).goBack()).toBe(false);
    s.runs.length = 0;
    fs.appendFileSync(path.join(s.dir, "installer.exe"), "x");
    expect(await s.at("1.1.0").goBack()).toBe(false);
    expect(s.runs).toEqual([]);
    for (const bad of ["{", "null", JSON.stringify({ from: "../x", to: "1.1.0", sha512: "0".repeat(128) })]) {
      fs.mkdirSync(s.dir, { recursive: true });
      fs.writeFileSync(path.join(s.dir, "installer.exe"), program("1.0.0"));
      fs.writeFileSync(path.join(s.dir, "update.json"), bad);
      expect([s.at("1.1.0").previous(), s.at("1.1.0").started()]).toEqual(["", ""]);
    }
  });

  it("reads the version as Windows writes it, and finds the updater's folder from the package", () => {
    const s = setup();
    const f = path.join(s.root, "a.exe");
    for (const [raw, v] of [["0.9.50", "0.9.50"], ["0.9.50.0", "0.9.50"], ["1.0.0-beta.2", "1.0.0-beta.2"]]) { fs.writeFileSync(f, program(raw)); expect(programVersion(f)).toBe(v); }
    fs.writeFileSync(f, "no version");
    expect(programVersion(f)).toBe("");
    fs.writeFileSync(path.join(s.root, "app-update.yml"), "owner: x\nupdaterCacheDirName: '@filowdesktop-updater'\n");
    const find = (o = {}) => cachedInstaller({ resourcesPath: s.root, localAppData: "L", platform: "win32", ...o });
    expect(find()).toBe(path.join("L", "@filowdesktop-updater", "installer.exe"));
    expect([find({ platform: "darwin" }), find({ localAppData: "" }), find({ resourcesPath: "nowhere" })]).toEqual(["", "", ""]);
    fs.writeFileSync(path.join(s.root, "app-update.yml"), "updaterCacheDirName: ../../evil\n");
    expect(find()).toBe("");
  });
});

describe("starting the kept installer", () => {
  const go = async (after: number, how: "exit" | "error", code = 0) => {
    let starts = 0;
    const run = () => {
      starts++;
      const child = Object.assign(new EventEmitter(), { unref() {} });
      setTimeout(() => child.emit(how, how === "exit" ? code : new Error("x")), after);
      return child;
    };
    const t0 = performance.now(), ok = await startInstaller("i.exe", ["/S"], { run, holdMs: 120 });
    await new Promise((r) => setTimeout(r, 60));
    return { ok, starts, long: performance.now() - t0 > 160 };
  };
  it("stays until it is at work", async () => {
    expect(await go(2000, "exit")).toEqual({ ok: true, starts: 1, long: true });
    expect(await go(5, "exit", 0)).toEqual({ ok: true, starts: 1, long: false });
  });
  it("starts it once: a refused administrator question does not come back", async () => {
    expect(await go(5, "exit", 2)).toEqual({ ok: false, starts: 1, long: false });
    expect(await go(5, "error")).toEqual({ ok: false, starts: 1, long: false });
  });
  it("waits longer than Windows waits for an answer to that question", () => {
    expect(Number(/holdMs = ([\d_]+)/.exec(startInstaller.toString())![1].replace(/_/g, ""))).toBeGreaterThan(120_000);
  });

  it("waits a minute for the installer of the update, from both places that offer to go back", () => {
    const [, pause, tries] = /pauseMs = (\d+), tries = (\d+)/.exec(createRollback.toString())!;
    expect(Number(pause) * Number(tries)).toBeGreaterThanOrEqual(60_000);
    for (const file of ["main.js", "boot.js"]) {
      expect(fs.readFileSync(path.join(__dirname, file), "utf8"), file).toMatch(/cacheFile: [^\n]*cachedInstaller\(\{ resourcesPath: process\.resourcesPath, localAppData: process\.env\.LOCALAPPDATA \}\)/);
    }
  });
  it.runIf(process.platform === "win32")("waits while the installer of the update is still open, and gives up without starting a second one", async () => {
    const s = setup();
    await s.at("1.0.0").keep("1.1.0");
    const pending = path.join(s.root, "pending"), update = path.join(pending, "Filow-1.1.0-win-x64.exe");
    fs.mkdirSync(pending);
    fs.copyFileSync(path.join(process.env.SystemRoot!, "System32", "PING.EXE"), update);
    const child = spawn(update, ["-n", "30", "127.0.0.1"], { stdio: "ignore", windowsHide: true });
    const ended = new Promise((r) => child.once("exit", r));
    await new Promise((r) => child.once("spawn", r));
    let done = false;
    try {
      expect(await s.at("1.1.0", true, { pauseMs: 10, tries: 3 }).goBack()).toBe(false);
      expect([s.runs.length, s.logs.at(-1), s.at("1.1.0").previous()]).toEqual([0, "update: the installer of the update is still open", "1.0.0"]);
      const back = s.at("1.1.0", true, { pauseMs: 10, tries: 500 }).goBack().then((ok: boolean) => { done = true; return ok; });
      await new Promise((r) => setTimeout(r, 150));
      expect([done, s.runs.length]).toEqual([false, 0]);
      child.kill();
      expect([await back, s.runs.length]).toEqual([true, 1]);
    } finally { child.kill(); await ended; }
  });
});

describe("the update waits for the copy", () => {
  it("installs only after it, and a quit meanwhile waits too", async () => {
    const order: string[] = [];
    let copied = () => {};
    const updater = { checkForUpdates: async () => ({ updateInfo: { version: "1.1.0", sha512: "s" } }), quitAndInstall: () => order.push("install") };
    const app = { quit: () => order.push("quit") };
    const guard = createUpdaterGuard({ updater, app, beforeInstall: () => new Promise<void>((r) => { order.push("copy"); copied = () => { order.push("copied"); r(); }; }) });
    guard.recordDownloaded({ version: "1.1.0", sha512: "s" });
    const done = guard.install();
    await new Promise((r) => setTimeout(r, 20));
    let held = false;
    expect(guard.handleBeforeQuit({ preventDefault: () => { held = true; } })).toBe(true);
    expect([held, order]).toEqual([true, ["copy"]]);
    copied();
    await done;
    expect(order).toEqual(["copy", "copied", "install"]);
  });
});

describe("the desktop app", () => {
  const main = fs.readFileSync(require.resolve("./main.js"), "utf8").replace(/\r\n/g, "\n");
  it("offers it before anything else can fail, from the error window too, and forgets it only after a good start", () => {
    expect(main).toContain("async function main() {\n  if (await offerGoBack()) return;\n");
    expect(main).toContain("if (choice === 2) return void goBackAndQuit(previous);");
    expect(main).toContain("  quitting = true;\n  startEnded();\n");
    expect(main).toContain("if (response !== 1) return false;\n  await goBackAndQuit(previous);\n  return true;");
    expect(main).toMatch(/showAtStart\(win\);\n {6}startedWell\(\);/);
    expect(main.match(/rollback\.good\(\)/g)).toHaveLength(2);
  });

  /** The real lines of main.js that end a start, in one small world. */
  const world = () => {
    const part = (from: string, to: string) => { const a = main.indexOf(from); expect(a, from).toBeGreaterThan(0); return main.slice(a, main.indexOf(to, a) + to.length); };
    const body = `let startupFailureShown = false, quitting = false, mainStarted = false, startedTimer, portWasTaken = false, startupTransition = false;
      const dialog = { showErrorBox() {} }, mt = (k) => k, app = { quit: () => quit() };
      ${part("function startEnded() {", "\n}\n")}
      ${part("async function goBackAndQuit(previous) {", "\n}\n")}
      ${part("function startedWell() {", "\n}\n")}
      const fail = (err) => { ${part("  startupFailureShown = true;\n  mainStarted = false;", "clearTimeout(startedTimer);")}
        ${part("  portWasTaken = typeof err", "rollback.previous();")}
        return previous; };
      const quit = () => { quitting = true; startEnded(); };
      return { startedWell, fail, quit, goBackAndQuit };`;
    const told: string[] = [], timers = new Map<number, () => void>();
    let n = 0;
    const clock = { ms: 5000 };
    const rollback = { previous: () => "1.0.0", goBack: async () => told.push("going back") > 0, good: () => told.push("good"), closedEarly: () => told.push("closed early") };
    const w = new Function("rollback", "performance", "setTimeout", "clearTimeout", body)(rollback, { now: () => clock.ms }, (f: () => void) => { timers.set(++n, f); return n; }, (id: number) => timers.delete(id));
    return { ...w, told, clock, later: () => { for (const f of [...timers.values()]) f(); } };
  };
  it("keeps the copy when the start fails after the window was shown, also when the timer is overdue", () => {
    const a = world(); a.startedWell(); a.later(); expect(a.told).toEqual(["good"]);
    const b = world(); b.startedWell(); expect(b.fail(new Error("x"))).toBe("1.0.0"); b.later(); b.quit(); expect(b.told).toEqual([]);
    const c = world(); c.quit(); expect(c.told).toEqual(["closed early"]);
    const d = world(); d.startedWell(); d.quit(); expect(d.told).toEqual(["good"]);
  });
  it("counts a start that hung until the user closed it, and not one that met a taken port", async () => {
    const hung = world(); hung.clock.ms = 16_000; hung.quit(); expect(hung.told).toEqual([]);
    const port = world(); port.clock.ms = 60_000; expect(port.fail("the port is taken")).toBe(""); port.quit(); expect(port.told).toEqual(["closed early"]);
    const back = world(); await back.goBackAndQuit("1.0.0"); expect(back.told).toEqual(["going back"]);
  });
  it("asks in the language the user chose, before the settings are loaded", () => {
    const a = main.indexOf("async function offerGoBack() {"), part = main.slice(a, main.indexOf("\n}\n", a));
    expect(part.indexOf("settings.lang = JSON.parse(")).toBeGreaterThan(0);
    expect(part.indexOf("settings.lang = JSON.parse(")).toBeLessThan(part.indexOf("dialog.showMessageBox("));
  });

  /** boot.js itself, in a package where these files are missing. */
  const boot = async (missing: string[], choice: number, version = "1.1.0") => {
    const s = setup();
    await s.at("1.0.0").keep("1.1.0");
    const boxes: { detail: string; buttons: string[] }[] = [], errors: string[] = [], exits: number[] = [], ran: string[] = [];
    const app = { isPackaged: true, getVersion: () => version, getPath: () => s.root, getLocale: () => "it-IT", setPath() {}, exit: (c: number) => exits.push(c), whenReady: async () => {} };
    const dialog = { showMessageBoxSync: (o: { detail: string; buttons: string[] }) => { boxes.push(o); return choice; }, showErrorBox: (_: string, text: string) => errors.push(text) };
    const real = require("./update-rollback.js");
    const load = (name: string) => {
      if (missing.includes(name)) throw new Error(`Cannot find module '${name}'`);
      if (name === "electron") return { app, dialog };
      if (name === "./update-rollback") return { ...real, createRollback: (o: object) => real.createRollback({ ...o, run: async (f: string) => { ran.push(path.basename(f)); return true; } }) };
      if (name === "./vendor/i18n") return i18n; // the source: the built file is not in git
      return name.startsWith("node:") ? require(name) : name === "./main.js" ? {} : require(name);
    };
    const code = fs.readFileSync(require.resolve("./boot.js"), "utf8");
    new Function("require", "process", "console", code)(load, { argv: [], env: {} }, { error() {} });
    if (missing.length) await vi.waitFor(() => expect(exits).toHaveLength(1));
    return { boxes, errors, exits, ran, log: fs.existsSync(path.join(s.root, "startup.log")) };
  };
  it("offers the version before when a file of the new version is missing", async () => {
    const a = await boot(["./main.js"], 1);
    expect([a.boxes[0].buttons, a.ran, a.errors, a.log]).toEqual([["Chiudi", "Torna alla 1.0.0"], ["installer.exe"], [], true]);
    expect(a.boxes[0].detail).toContain("Filow si chiude e si riapre da solo.");
    expect((await boot(["./main.js"], 0)).ran).toEqual([]);
    expect((await boot(["./main.js"], 0, "1.0.0")).boxes[0].buttons).toEqual(["Chiudi"]); // not after an update
  });
  it("still says what happened when its own helpers are missing too, and says nothing on a good start", async () => {
    const a = await boot(["./main.js", "./vendor/i18n", "./qa.js"], 1);
    expect([a.boxes[0].buttons, a.ran]).toEqual([["Close", "Go back to 1.0.0"], ["installer.exe"]]);
    const b = await boot(["./main.js", "./update-rollback"], 0);
    expect([b.boxes[0].buttons, b.boxes[0].detail.includes("./main.js")]).toEqual([["Chiudi"], true]);
    const c = await boot([], 0);
    expect([c.boxes, c.exits]).toEqual([[], []]);
  });

  it("starts through boot.js, which needs nothing that may be missing", () => {
    const pkg = JSON.parse(fs.readFileSync(require.resolve("./package.json"), "utf8"));
    expect(pkg.main).toBe("boot.js");
    for (const f of ["boot.js", "main.js", "update-rollback.js"]) expect(pkg.build.files).toContain(f);
    const text = fs.readFileSync(require.resolve("./boot.js"), "utf8");
    const needs = (s: string) => [...s.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1]).filter((n) => !n.startsWith("node:"));
    expect(needs(text).sort()).toEqual(["./main.js", "./qa.js", "./update-rollback", "./vendor/i18n", "electron"]);
    expect(needs(fs.readFileSync(require.resolve("./update-rollback.js"), "utf8"))).toEqual([]);
  });
});
