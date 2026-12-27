// @vitest-environment jsdom
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it } from "vitest";
import { clearSpeed, readSpeed, SPEED_KEY } from "@/lib/buddy/speed";
import { recentQuestions } from "@/lib/buddy/recent";

const require = createRequire(import.meta.url);
const lib = require("./shots-lib.cjs");

describe("parseArgs", () => {
  it("defaults: every shot, both themes, English, 420 px; --out is required", () => {
    expect(lib.parseArgs(["--out", "x"])).toEqual({ shots: Object.keys(lib.SHOTS), themes: ["dark", "light"], langs: ["en"], width: 420, out: "x", app: null });
    expect(() => lib.parseArgs([])).toThrow(/--out is required/);
  });
  it("named shots, all, comma lists; unknown names and options are refused with the known ones", () => {
    const o = lib.parseArgs(["--shot", "panel-speed", "--theme", "light", "--lang", "it,ja", "--width", "360", "--out", "o"]);
    expect([o.shots, o.themes, o.langs, o.width]).toEqual([["panel-speed"], ["light"], ["it", "ja"], 360]);
    expect(lib.parseArgs(["--lang", "all", "--out", "o"]).langs).toEqual(["en", "it", "ro", "ru", "ja"]);
    expect(() => lib.parseArgs(["--shot", "panel-nope", "--out", "o"])).toThrow(/unknown shot: panel-nope \(known: panel-empty/);
    expect(() => lib.parseArgs(["--theme", "blue", "--out", "o"])).toThrow(/unknown theme/);
    expect(() => lib.parseArgs(["--zoom", "2", "--out", "o"])).toThrow(/unknown option --zoom/);
    expect(() => lib.parseArgs(["--out"])).toThrow(/--out needs a value/);
    expect(() => lib.parseArgs(["--out", "--shot"])).toThrow(/--out needs a value/);
    for (const w of ["319", "1921", "400.5", "wide"]) expect(() => lib.parseArgs(["--width", w, "--out", "o"])).toThrow(/--width/);
  });
});

describe("the shots", () => {
  it("each has a page on the web app, a ready selector, and a kebab-case name", () => {
    for (const [name, s] of Object.entries<Record<string, unknown>>(lib.SHOTS)) {
      expect(name).toMatch(/^[a-z]+(-[a-z]+)+$/);
      expect(s.page).toMatch(/^\/okfilow\//);
      expect(typeof s.ready).toBe("string");
    }
    expect(lib.shotFile("panel-speed", "dark", "ja", 360)).toBe("panel-speed-dark-ja-360");
  });
  it("seed: only the sample data, the language and the theme, as strings", () => {
    const seed = lib.seedStorage("panel-speed", "light", "it");
    expect(Object.keys(seed).sort()).toEqual(["okfilow.history.v1", "okfilow.speed.v1", "prefs:lang", "prefs:theme"]);
    expect(Object.values(seed).every((v) => typeof v === "string")).toBe(true);
    expect([seed["prefs:lang"], seed["prefs:theme"]]).toEqual(["it", "light"]);
    expect(lib.seedStorage("panel-empty", "dark", "en")).toEqual({ "prefs:lang": "en", "prefs:theme": "dark" });
    expect(() => lib.seedStorage("nope", "dark", "en")).toThrow(/unknown shot/);
  });
  beforeEach(() => { localStorage.clear(); clearSpeed(false); });
  it("the sample data is what the panel reads back: every speed record kept, three recent questions, the phone one left out", () => {
    const seed = lib.seedStorage("panel-speed", "dark", "en");
    localStorage.setItem(SPEED_KEY, seed[SPEED_KEY]);
    clearSpeed(false);
    expect(readSpeed()).toHaveLength(5);
    expect(readSpeed()).toEqual(JSON.parse(seed[SPEED_KEY])); // nothing dropped by the read-back checks
    const recent = recentQuestions(JSON.parse(seed["okfilow.history.v1"]));
    expect(recent).toHaveLength(3);
    expect(recent).not.toContain("from a phone");
  });
  it("the same pictures on every run: the sample times are fixed", () => {
    expect(lib.seedStorage("panel-speed", "dark", "en")).toEqual(lib.seedStorage("panel-speed", "dark", "en"));
    expect(JSON.parse(lib.seedStorage("panel-speed", "dark", "en")[SPEED_KEY])[0].at).toBe(new Date(2026, 11, 25, 9, 49).getTime());
  });
});

describe("the stand-in bridge", () => {
  it("answers settings with a fixed status, lists with [], listeners with an unsubscribe, the rest with undefined", async () => {
    const w = window as unknown as { okFilow?: Record<string, unknown> };
    delete w.okFilow;
    new Function(lib.BRIDGE_STUB)();
    const b = w.okFilow as Record<string, (...a: unknown[]) => unknown> & { agents: { list: () => Promise<unknown>; onDone: () => unknown } };
    expect(await b.status()).toMatchObject({ onboarded: true, provider: "local", voice: "off" });
    expect(await b.agents.list()).toEqual([]);
    expect(typeof b.onState(() => {})).toBe("function");
    expect(typeof b.agents.onDone()).toBe("function");
    expect(await b.askSomething("x")).toBeUndefined();
    expect((b as Record<string, unknown>).then).toBeUndefined(); // never mistaken for a promise
  });
});

describe("verdict", () => {
  it("names each problem; nothing seen: no problems", () => {
    expect(lib.verdict({ errors: [], wide: false, clipped: [], outside: [] })).toEqual([]);
    expect(lib.verdict({ errors: ["TypeError: x"], wide: true, clipped: ["Thinking 1.2 s"], outside: ["okf-speed-row"] })).toEqual([
      "page error: TypeError: x", "the page is wider than the window", "text cut off: Thinking 1.2 s", "outside the box: okf-speed-row",
    ]);
  });
});
