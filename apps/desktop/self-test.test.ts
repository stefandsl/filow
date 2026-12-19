import { mkdtempSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const { prepare, runChecks, partChecks, PAGES, PRELOADS } = createRequire(import.meta.url)("./self-test.js");

let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "filow-self-test-")); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("--self-test: the start", () => {
  it("leaves an ordinary start alone", () => {
    const env = { FILOW_PORT: "5000", FILOW_OFFLINE: "0" };
    expect(prepare(["Filow.exe", "--self-testing=x", "talk.md"], env)).toBeNull();
    expect(env).toEqual({ FILOW_PORT: "5000", FILOW_OFFLINE: "0" });
  });

  it("gives the run its own profile, offline, and nothing this computer sets for Filow", () => {
    const dir = join(root, "new");
    const env: Record<string, string> = { PATH: "p", FILOW_SESSION_URL: "https://relay.example", FILOW_USER_DATA_DIR: "C:/me", FILOW_PORT: "5000",
      INTELLIPROMPTER_PORT: "1", OLLAMA_URL: "http://127.0.0.1:11434" };
    expect(prepare(["Filow.exe", `--self-test=${dir}`], env)).toEqual({ dir });
    expect(env).toEqual({ PATH: "p", FILOW_USER_DATA_DIR: join(dir, "profile"), FILOW_PORT: "5000", FILOW_SESSION_PORT: "24748",
      FILOW_OFFLINE: "1", OLLAMA_URL: "http://127.0.0.1:0" });
  });

  it("refuses a folder with something in it, a relative path, a file and no path, and changes nothing", () => {
    writeFileSync(join(root, "mine.txt"), "x");
    for (const arg of [`--self-test=${root}`, "--self-test=here", `--self-test=${join(root, "mine.txt")}`, "--self-test"]) {
      const env = { FILOW_PORT: "5000" };
      expect(prepare(["Filow.exe", arg], env), arg).toEqual({ error: expect.any(String) });
      expect(env).toEqual({ FILOW_PORT: "5000" });
    }
    expect(existsSync("here")).toBe(false);
  });
});

describe("--self-test: the result", () => {
  const result = () => JSON.parse(readFileSync(join(root, "result.json"), "utf8"));

  it("is 0 only when every check passed", async () => {
    expect(await runChecks({ dir: root, info: { version: "1" }, checks: [["a", () => "fine"], ["b", async () => {}]] })).toBe(0);
    expect(result()).toMatchObject({ ok: true, version: "1", checks: [{ name: "a", ok: true, detail: "fine" }, { name: "b", ok: true, detail: "" }] });
    expect(await runChecks({ dir: root, checks: [] })).toBe(1); // nothing checked is not a pass
  });

  it("goes on after a check that throws, rejects or never answers, and says which", async () => {
    expect(await runChecks({ dir: root, partMs: 20, checks: [
      ["throws", () => { throw new Error("gone"); }], ["rejects", async () => { throw "bad"; }], ["hangs", () => new Promise(() => {})], ["last", () => "ran"],
    ] })).toBe(1);
    expect(result()).toMatchObject({ ok: false, checks: [
      { name: "throws", ok: false, detail: "gone" }, { name: "rejects", ok: false, detail: "bad" },
      { name: "hangs", ok: false, detail: "no answer in 0.02 s" }, { name: "last", ok: true, detail: "ran" },
    ] });
  });
});

describe("--self-test: its time", () => {
  it("gives a check its own limit, and fails what is left when the time is over, with a result", async () => {
    const slow = () => new Promise((r) => setTimeout(() => r("done"), 60));
    expect(await runChecks({ dir: root, partMs: 10, totalMs: 80, checks: [["server", slow, 500], ["hangs", () => new Promise(() => {}), 500], ["late", () => "ran"]] })).toBe(1);
    const { checks } = JSON.parse(readFileSync(join(root, "result.json"), "utf8"));
    expect(checks.map((c: { ok: boolean }) => c.ok)).toEqual([true, false, false]);
    expect(checks[2].detail).toContain("not run");
  });
});

describe("--self-test: what it covers", () => {
  const files = (pattern: RegExp, dir: string): string[] => createRequire(import.meta.url)("node:fs").readdirSync(dir, { recursive: true })
    .map((f: string) => String(f).replace(/\\/g, "/")).filter((f: string) => pattern.test(f) && !f.includes("node_modules"));

  it("every page and every bridge of the app", () => {
    const pages = files(/(^|\/)page\.tsx$/, join(__dirname, "../web/app")).map((f) => `/${f.replace(/\/?page\.tsx$/, "")}`);
    expect([...PAGES].sort()).toEqual(pages.sort());
    expect([...PRELOADS].sort()).toEqual(files(/preload\.js$/, __dirname).filter((f) => !f.startsWith("vendor/")).sort());
  });

  it("the Windows programs only where a build has them", () => {
    const names = (platform: string, arch: string) => partChecks({ platform, arch }).map(([n]: [string]) => n);
    expect(names("win32", "x64")).toEqual(["speech to text", "natural voice", "punctuation", "hold keys", "updater", "screen names helper", "dictation helper", "cleanup program"]);
    expect(names("win32", "arm64")).toHaveLength(6);
    expect(names("darwin", "arm64")).toHaveLength(5);
  });

  it("is what the app runs instead of its own start, and the installer check runs it", () => {
    const main = readFileSync(join(__dirname, "main.js"), "utf8");
    expect(main).toContain("app.whenReady().then(SELF_TEST ? selfTest : main)");
    expect(main).toMatch(/serverHost = \(\) => \(SELF_TEST \|\|/); // this computer only: no firewall question
    expect(main.indexOf('require("./self-test").prepare(')).toBeLessThan(main.indexOf("process.env.FILOW_"));
    const smoke = readFileSync(join(__dirname, "../../tools/release/smoke-windows.ps1"), "utf8");
    expect(smoke).toContain("--self-test=");
    expect(smoke.indexOf("--self-test=")).toBeLessThan(smoke.indexOf("$report.exitCode = 0"));
  });
});
