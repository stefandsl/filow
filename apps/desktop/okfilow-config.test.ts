import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { DEFAULTS, HOTKEYS, nextCfg } = require("./okfilow-config.js");

describe("okfilow-config: what a stored OK Filow setting may be", () => {
  it("okfilow.js hands out the same objects (one source)", () => {
    const okf = require("./okfilow.js");
    expect(okf.DEFAULTS).toBe(DEFAULTS);
    expect(okf.HOTKEYS).toBe(HOTKEYS);
    expect(okf.nextCfg).toBe(nextCfg);
  });
  it("the defaults pass their own check unchanged", () => {
    expect(nextCfg(DEFAULTS, {})).toEqual({ ...DEFAULTS, voiceChosen: false });
  });
  it("whatever a window sends, every field comes back valid", () => {
    const n = nextCfg(DEFAULTS, { hotkey: "ctrl+x", provider: "evil", voice: "loud", naturalVoice: 42, color: "red", agentCli: "rm", answerDir: "x".repeat(900), computerUseDriver: "?", eyeKey: "ctrl+alt+k", inkKey: "ctrl+shift+f9", onboarded: "yes" });
    expect(n).toMatchObject({ hotkey: "ctrl+alt", provider: "local", voice: "system", naturalVoice: 9, color: "#ffb600", agentCli: "auto", computerUseDriver: "filow", eyeKey: "ctrl+alt+shift+h", inkKey: "ctrl+shift+f9", onboarded: false });
    expect(n.answerDir).toHaveLength(500);
  });
  it("every on/off switch is on only for a real true", () => {
    for (const k of ["typedVoice", "onboarded", "allScreens", "allowScreenshots", "answerLog", "memory", "computerUse"]) {
      expect(nextCfg(DEFAULTS, { [k]: "true" })[k], k).toBe(false);
      expect(nextCfg(DEFAULTS, { [k]: 1 })[k], k).toBe(false);
      expect(nextCfg(DEFAULTS, { [k]: true })[k], k).toBe(true);
    }
  });
  it("what the patch does not name stays as it was; voiceChosen false hands the voice back", () => {
    const was = nextCfg(DEFAULTS, { voice: "natural", color: "#123456" });
    expect(was.voiceChosen).toBe(true);
    expect(nextCfg(was, { speed: 1.1 }).color).toBe("#123456");
    expect(nextCfg(was, { voice: "natural", voiceChosen: false }).voiceChosen).toBe(false);
  });
});
