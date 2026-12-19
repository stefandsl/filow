// Pure logic of the first-run welcome (docs/welcome/ONBOARDING-V2.md): which steps a run shows and how
// the microphone check reads its input. No DOM here, so it is unit tested; welcome.ts wires it up.

export type StepId = "language" | "intro" | "mic" | "setup" | "preferences";

/**
 * A first run is a guided flow, one decision per step. Reopened later from the menu (Filow > Welcome...)
 * the window is the preferences page. The setup step is left out when the installer already chose.
 */
export function welcomeSteps({ firstRun, askSetup }: { firstRun: boolean; askSetup: boolean }): StepId[] {
  if (!firstRun) return ["preferences"];
  return askSetup ? ["language", "intro", "mic", "setup"] : ["language", "intro", "mic"];
}

/**
 * Where a first run that was cut off (a power cut, a crash, quitting from the tray) goes on. Never straight
 * onto the microphone step: it opens the microphone, which takes a click, and if that stopped the app, every
 * start would stop it again. A step this run does not have (the setup question was answered) starts over.
 */
export function resumeIndex(steps: StepId[], reached: string | undefined): number {
  const at = steps.indexOf(reached as StepId);
  return steps[at] === "mic" ? at - 1 : Math.max(0, at);
}

/**
 * The setup step asks "download?" only when there is something to fetch and a way to fetch it. Ready for a
 * first take does not end the offer: the rest of the recommendation is still offered (review T3 finding 4).
 */
export function offersDownload(offer: { online: boolean; unknown?: boolean; downloadGb: number }): boolean {
  return offer.online && !offer.unknown && offer.downloadGb > 0;
}

/**
 * The size the setup step shows and asks about: the offer's total, less the share of the cleanup model
 * (S1-mini by Superwhisper) when its line is unticked.
 */
export function offerGb(offer: { downloadGb: number; bytes?: number; cleanup?: { gb: number; bytes?: number } | null }, cleanupTicked: boolean): number {
  if (offer.bytes !== undefined) return Math.round((offer.bytes - (cleanupTicked ? 0 : offer.cleanup?.bytes ?? 0)) / 1e8) / 10;
  if (cleanupTicked || !offer.cleanup) return offer.downloadGb;
  return Math.max(0, Math.round((offer.downloadGb - offer.cleanup.gb) * 10) / 10);
}

/**
 * Escape (review T3 finding 9) does what the visible secondary button does ("Not now" on the setup step).
 * With no secondary button it does nothing: the welcome has no "cancel", and closing it completes it, so
 * a stray Escape must not end the guide. Never on a held key, never from an open list or while composing.
 */
export function escapeAction(e: { key: string; repeat: boolean; isComposing: boolean; defaultPrevented: boolean; inSelect: boolean }, secondaryShown: boolean): "secondary" | null {
  if (e.key !== "Escape" || e.repeat || e.isComposing || e.defaultPrevented || e.inSelect) return null;
  return secondaryShown ? "secondary" : null;
}

export type MicErrorKind = "none" | "blocked" | "busy";

/** getUserMedia error name to what the user can do about it. */
export function micErrorKind(name: string): MicErrorKind {
  if (/^(NotFoundError|OverconstrainedError|DevicesNotFoundError)$/.test(name)) return "none";
  if (/^(NotAllowedError|SecurityError|PermissionDeniedError)$/.test(name)) return "blocked";
  return "busy";
}

/** Displayed level that counts toward the microphone check. */
export const MIC_SOUND_LEVEL = 0.5;
/** Sound needed, in total, before the check passes. */
export const MIC_HEARD_MS = 400;
/** Listening this long with no sound shows the "can't hear you" help. */
export const MIC_SILENT_MS = 6000;

export type MicState = { status: "listening" | "heard" | "silent" | MicErrorKind; heardMs: number; listenedMs: number };

export function startMic(): MicState {
  return { status: "listening", heardMs: 0, listenedMs: 0 };
}

/** The Try again row shows when the check failed or heard nothing; it hides while listening and once heard. */
export function micActionsShown(status: MicState["status"]): boolean {
  return status !== "listening" && status !== "heard";
}

/**
 * Keyboard focus when the Try again row shows or hides (review T3 finding 3). Focus on a button that hides
 * would fall to the page, so it waits on the status line (a live region that says "Listening..."); when the
 * row comes back (the check failed again) it returns to Try again. Focus anywhere else is left alone.
 */
export function micFocusMove(actionsShown: boolean, focus: "actions" | "status" | "other"): "status" | "retry" | null {
  if (!actionsShown && focus === "actions") return "status";
  if (actionsShown && focus === "status") return "retry";
  return null;
}

/**
 * Microphones plugged in or out during the check (review T3 finding 5). No input left: say "No microphone".
 * One came back (or appeared) after the check failed or heard nothing: check again on its own.
 */
export function micDeviceChange(status: MicState["status"], hasInput: boolean): "none" | "restart" | null {
  if (!hasInput) return status === "none" ? null : "none";
  return status === "none" || status === "busy" || status === "silent" ? "restart" : null;
}

/** One meter frame: dtMs of audio at `level`. Heard is final; errors are left to the caller. */
export function micTick(state: MicState, level: number, dtMs: number): MicState {
  if (state.status !== "listening" && state.status !== "silent") return state;
  const heardMs = state.heardMs + (level >= MIC_SOUND_LEVEL ? dtMs : 0);
  const listenedMs = state.listenedMs + dtMs;
  if (heardMs >= MIC_HEARD_MS) return { status: "heard", heardMs, listenedMs };
  return { status: listenedMs >= MIC_SILENT_MS ? "silent" : "listening", heardMs, listenedMs };
}

// Japanese phrase-aware breaking: split text into natural bunsetsu chunks so Chromium never breaks
// inside a kanji/katakana word, a shortcut chord, or before an orphan inflection/particle/punctuation.
const JA_COMPOUND_RE = /(?:(?:Control|Ctrl|Alt|Option|Shift|Win|Command|Super)(?:\s*\+\s*(?:Control|Ctrl|Alt|Option|Shift|Win|Command|Super))+|OK Filow|QRコード)/g;
const JA_OPEN_PUNCT = /^[「（『【([{]+$/;
const JA_CLOSE_PUNCT = /^[。、」）！？・』】.,:;!?)\]}]+$/;
const JA_KATA = /^[\u30A1-\u30FA\u30FC]+$/;
const JA_HIRA = /^[\u3041-\u309Fー]+$/;
const JA_KANJI_SUFFIX = /^的$/;
const JA_CLAUSE_END = /[。、！？・]$/;

/** Split Japanese text into unbroken phrase chunks aligned with Intl.Segmenter word boundaries. */
export function segmentJaPhrases(text: string): string[] {
  if (!text) return [];
  const rawTokens: string[] = [];
  const seg = new Intl.Segmenter("ja", { granularity: "word" });
  let last = 0;
  for (const match of text.matchAll(JA_COMPOUND_RE)) {
    const start = match.index ?? 0;
    if (start > last) {
      for (const s of seg.segment(text.slice(last, start))) rawTokens.push(s.segment);
    }
    rawTokens.push(match[0]);
    last = start + match[0].length;
  }
  if (last < text.length) {
    for (const s of seg.segment(text.slice(last))) rawTokens.push(s.segment);
  }

  // Merge consecutive katakana segments (e.g. スマ+ホ -> スマホ, サイド+バー -> サイドバー).
  const tokens: string[] = [];
  for (const tok of rawTokens) {
    if (tokens.length > 0 && JA_KATA.test(tokens[tokens.length - 1]) && JA_KATA.test(tok)) {
      tokens[tokens.length - 1] += tok;
    } else {
      tokens.push(tok);
    }
  }

  // Group into natural bunsetsu phrases while respecting opening/closing punctuation.
  const phrases: string[] = [];
  let pendingOpen = "";
  for (const tok of tokens) {
    if (JA_OPEN_PUNCT.test(tok)) {
      pendingOpen += tok;
      continue;
    }
    if (pendingOpen) {
      phrases.push(pendingOpen + tok);
      pendingOpen = "";
      continue;
    }
    const prev = phrases[phrases.length - 1];
    if (prev && !JA_CLAUSE_END.test(prev) && (JA_CLOSE_PUNCT.test(tok) || JA_HIRA.test(tok) || JA_KANJI_SUFFIX.test(tok))) {
      phrases[phrases.length - 1] = prev + tok;
      continue;
    }
    phrases.push(tok);
  }
  if (pendingOpen) {
    if (phrases.length > 0) phrases[phrases.length - 1] += pendingOpen;
    else phrases.push(pendingOpen);
  }
  return phrases;
}

/**
 * Compute the scrollTop needed to bring an opened disclosure cleanly above a sticky bottom action
 * bar without scrolling the disclosure's own top out of view.
 */
export function revealScrollTop(
  panelScrollTop: number,
  panelTop: number,
  visibleBottom: number,
  targetTop: number,
  targetBottom: number,
  pad = 8,
): number {
  const neededDown = targetBottom + pad - visibleBottom;
  if (neededDown <= 0) return panelScrollTop;
  const maxShift = Math.max(0, targetTop - (panelTop + pad));
  return Math.max(0, Math.round(panelScrollTop + Math.min(neededDown, maxShift)));
}

/** Honor prefers-reduced-motion when scrolling UI panels programmatically. */
export function scrollBehaviorForMotion(reducedMotion: boolean): ScrollBehavior {
  return reducedMotion ? "instant" : "smooth";
}
