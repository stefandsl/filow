import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { createRollback, programVersion, cachedInstaller } = require("./update-rollback.js");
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
  const at = (version: string, ok = true) => createRollback({ dir, cacheFile, version, logLine: (l: string) => logs.push(l), run: async (f: string, a: string[]) => { runs.push([path.basename(f), fs.readFileSync(f).equals(program("1.0.0")), a]); return ok; } });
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
    expect(main).toContain("if (mainStarted) rollback.good();");
    expect(main).toMatch(/showAtStart\(win\);\n {4}startedWell\(\);/);
    expect(main.match(/rollback\.good\(\)/g)).toHaveLength(2);
  });
});
