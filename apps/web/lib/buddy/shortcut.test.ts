import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { checkShortcut, pressedShortcut, SHORTCUT_RE } from "./shortcut";
import { okfText } from "./text";

const require = createRequire(import.meta.url);
const { customKey, keyChoice, EYE_KEYS } = require("../../../desktop/okfilow-stop.js");
const ev = (code: string, mods = "", keyCode?: number) => ({ code, keyCode, ctrlKey: mods.includes("c"), altKey: mods.includes("a"), shiftKey: mods.includes("s"), metaKey: mods.includes("m") });

describe("pressedShortcut: what a key press means while recording", () => {
  it("a letter or digit is the one on the keycap (Windows virtual key), as Electron registers it", () => {
    expect(pressedShortcut(ev("KeyZ", "cas", 89))).toEqual({ choice: "ctrl+alt+shift+y" }); // German keyboard: the key marked Y
    expect(pressedShortcut(ev("KeyQ", "cas", 65))).toEqual({ choice: "ctrl+alt+shift+a" }); // French keyboard: the key marked A
    expect(pressedShortcut(ev("KeyF", "cas", 70))).toEqual({ choice: "ctrl+alt+shift+f" }); // Russian keyboard: virtual key F
    expect(pressedShortcut(ev("Digit2", "cs", 50))).toEqual({ choice: "ctrl+shift+2" });
    expect(pressedShortcut(ev("Semicolon", "cas", 77))).toEqual({ choice: "ctrl+alt+shift+m" }); // French keyboard: the key marked M
    expect(pressedShortcut(ev("KeyM", "cas", 188))).toEqual({ unsupported: true }); // French keyboard: the key marked ","
    expect(pressedShortcut({ ...ev("KeyK", "cas", 75), repeat: true })).toBeNull(); // a held key repeats
  });
  it("modifiers, then a letter, a digit or F1-F24 (by place when there is no virtual key)", () => {
    expect(pressedShortcut(ev("KeyK", "cas"))).toEqual({ choice: "ctrl+alt+shift+k" });
    expect(pressedShortcut(ev("Digit7", "cs"))).toEqual({ choice: "ctrl+shift+7" });
    expect(pressedShortcut(ev("F9", "as"))).toEqual({ choice: "alt+shift+f9" });
    expect(pressedShortcut(ev("F24", "cs"))).toEqual({ choice: "ctrl+shift+f24" });
  });
  it("a modifier alone waits; Esc alone cancels; the Windows key and other keys are named", () => {
    for (const c of ["ControlLeft", "ShiftRight", "AltLeft", "MetaLeft", "AltGraph"]) expect(pressedShortcut(ev(c, "cas"))).toBeNull();
    expect(pressedShortcut(ev("Escape"))).toEqual({ cancel: true });
    expect(pressedShortcut(ev("Escape", "cs"))).toEqual({ unsupported: true });
    expect(pressedShortcut(ev("KeyL", "m"))).toEqual({ win: true });
    for (const c of ["Space", "Enter", "Tab", "ArrowUp", "F25", "Numpad1", "Backquote"]) expect(pressedShortcut(ev(c, "cs")), c).toEqual({ unsupported: true });
  });
});

describe("checkShortcut", () => {
  it("refuses with the reason: too few modifiers, AltGr, another OK Filow key, the talk keys", () => {
    expect(checkShortcut("ctrl+k")).toEqual({ block: "keyNeedsMods" });
    expect(checkShortcut("shift+f9")).toEqual({ block: "keyNeedsMods" });
    expect(checkShortcut("ctrl+alt+k")).toEqual({ block: "keyAltGr" });
    expect(checkShortcut("ctrl+alt+shift+h", { others: ["ctrl+alt+shift+h"] })).toEqual({ block: "keyUsed" });
    expect(checkShortcut("alt+shift+k", { talk: "alt+shift" })).toEqual({ block: "keyTalk" });
    expect(checkShortcut("alt+shift+k", { talk: "shift+alt" })).toEqual({ block: "keyTalk" }); // the same keys in another order
    expect(checkShortcut("ctrl+shift+f12")).toEqual({ block: "keyUsed" }); // the lesson stop key
    expect(checkShortcut("meta+k")).toEqual({ block: "keyUnsupported" });
    expect(checkShortcut("shift+alt+k")).toEqual({ block: "keyUnsupported" }); // modifiers in their fixed order only
  });
  it("keeps Ctrl + Shift with a warning, and three modifiers or Alt + Shift without one", () => {
    expect(checkShortcut("ctrl+shift+k", { talk: "ctrl+alt" })).toEqual({ warn: "keyCommon" });
    expect(checkShortcut("ctrl+alt+shift+k", { talk: "ctrl+alt", others: ["ctrl+alt+shift+h"] })).toEqual({});
    expect(checkShortcut("alt+shift+f9", { talk: "ctrl+alt" })).toEqual({});
  });
  it("every reason has words in every language", () => {
    for (const l of ["en", "it", "ro", "ru", "ja"] as const) {
      const t = okfText(l);
      for (const k of ["keyRecord", "keyRecordCancel", "keyRecording", "keyNeedsMods", "keyAltGr", "keyWin", "keyUsed", "keyTalk", "keyCommon", "keyUnsupported"] as const) expect(t(k), `${l} ${k}`).not.toBe(k);
    }
  });
});

describe("the desktop shell keeps what the panel keeps, and nothing else", () => {
  const mods = ["", "ctrl+", "alt+", "shift+", "ctrl+alt+", "ctrl+shift+", "alt+shift+", "ctrl+alt+shift+", "meta+", "ctrl+meta+", "shift+alt+"];
  const keysToTry = ["k", "0", "f1", "f24", "f25", "space", "K", ""];
  it("the same verdict for every modifier set and key", () => {
    for (const m of mods) for (const k of keysToTry) {
      const v = m + k;
      const panelKeeps = SHORTCUT_RE.test(v) && !checkShortcut(v).block;
      expect(customKey(v), v).toBe(panelKeeps);
    }
  });
  it("a recorded key is saved as it is; anything else falls back to the default", () => {
    expect(keyChoice("ctrl+shift+f9", EYE_KEYS)).toBe("ctrl+shift+f9");
    expect(keyChoice("none", EYE_KEYS)).toBe("none");
    for (const bad of ["ctrl+alt+k", "ctrl+k", "meta+shift+k", "ctrl+alt+shift+delete", 7, null]) expect(keyChoice(bad, EYE_KEYS)).toBe(EYE_KEYS[0]);
  });
});
