/**
 * Recording a shortcut of the user's own for a global OK Filow key (draw, eye, Pause/Resume), and the
 * rules it must meet. Idea from freefall's shortcut recorder (ShortcutRecorder.swift, MIT:
 * github.com/walidboulanouar/freefall): a shortcut Windows or Filow already uses is refused with the
 * reason; one that only might clash in some apps is kept with a warning. Whether another app has it
 * is Windows' answer when it is registered (apps/desktop/okfilow-stop.js bindKey: "taken").
 * The desktop shell checks the same format again (okfilow-stop.js customKey).
 */
import type { OkfKey } from "./text";

/** "ctrl+alt+shift+k", "ctrl+shift+f9": modifiers in this order, then one letter, digit or F1-F24. */
export const SHORTCUT_RE = /^(ctrl\+)?(alt\+)?(shift\+)?([a-z0-9]|f(?:[1-9]|1[0-9]|2[0-4]))$/;

type KeyEventLike = { code: string; keyCode?: number; repeat?: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean };
/** What a key press means while recording. null: a modifier alone (wait for the key). */
export type Pressed = { cancel: true } | { win: true } | { unsupported: true } | { choice: string };

export function pressedShortcut(e: KeyEventLike): Pressed | null {
  // a held key repeats: only the first press counts
  if (e.repeat) return null;
  if (/^(Control|Alt|Shift|Meta|OS)(Left|Right)?$/.test(e.code) || e.code === "AltGraph") return null;
  if (e.code === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) return { cancel: true };
  if (e.metaKey) return { win: true };
  // F1-F24 by their place. A letter or a digit by the Windows virtual key (keyCode) alone, as Electron registers it:
  // the key marked Y on a German keyboard is "y" and the key marked M on a French one is "m", wherever they sit.
  // Only without a virtual key (never on Windows) by the place on a US keyboard.
  const kc = e.keyCode ?? 0;
  const fkey = e.code.match(/^(F(?:[1-9]|1[0-9]|2[0-4]))$/)?.[1];
  const ch = fkey ?? (kc > 0 ? ((kc >= 65 && kc <= 90) || (kc >= 48 && kc <= 57) ? String.fromCharCode(kc) : undefined)
    : (e.code.match(/^Key([A-Z])$/) ?? e.code.match(/^Digit([0-9])$/))?.[1]);
  if (!ch) return { unsupported: true };
  const mods = [e.ctrlKey && "ctrl", e.altKey && "alt", e.shiftKey && "shift"].filter(Boolean);
  return { choice: [...mods, ch.toLowerCase()].join("+") };
}

/** Shortcuts Filow itself already holds elsewhere: the lesson stop key (apps/desktop/main.js lessonStopKey). */
export const FILOW_KEYS = ["ctrl+shift+f12"];

/** The modifiers of a shortcut or a talk chord, as a set string ("alt+ctrl" and "ctrl+alt" are the same). */
const modsOf = (s: string) => s.split("+").filter((p) => ["ctrl", "alt", "shift", "meta"].includes(p)).sort().join("+");

/**
 * Whether a recorded shortcut may be kept. `others`: the other OK Filow shortcuts; `talk`: the talk chord
 * the user holds ("ctrl+alt", ...). block: refused, with the reason; warn: kept, with a note.
 */
export function checkShortcut(choice: string, { others = [], talk }: { others?: string[]; talk?: string } = {}): { block?: OkfKey; warn?: OkfKey } {
  if (!SHORTCUT_RE.test(choice)) return { block: "keyUnsupported" };
  const mods = choice.split("+").slice(0, -1);
  if (mods.length < 2) return { block: "keyNeedsMods" };
  if (mods.length === 2 && mods.includes("ctrl") && mods.includes("alt")) return { block: "keyAltGr" };
  if (others.includes(choice) || FILOW_KEYS.includes(choice)) return { block: "keyUsed" };
  if (talk && modsOf(talk) === modsOf(choice)) return { block: "keyTalk" };
  if (mods.length === 2 && mods.includes("ctrl") && mods.includes("shift")) return { warn: "keyCommon" };
  return {};
}
