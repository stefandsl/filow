"use strict";
// OK Filow's stored settings (settings.okFilow): the defaults, the talk chords and the check every change
// goes through (nextCfg). Pure: okfilow.js reads and writes the settings file; this only says what is valid.
const { sanitizeConsent, applyConsentChanges } = require("./okfilow-outbound");
const { seeChoice, wordsOnlyList, EYE_KEYS, PAUSE_KEYS, INK_KEYS, keyChoice } = require("./okfilow-stop");
const { voiceSpeed } = require("./tts");

const DEFAULTS = {
  wakeWord: false,
  wakeSensitivity: "balanced",
  wakeBare: true,
  enabled: true,
  hotkey: "ctrl+alt",
  provider: "local",
  voice: "system",
  showAlways: false,
  shakeToClose: true,
  // Dictation's switch lives in settings.dictation (dictation.js); an old okFilow.dictation: false is
  // still read there until the user changes a dictation setting.
  /** Buddy, drawing and highlighter colour (HeyClicky's cursor_color_hex). */
  color: "#ffb600",
  /** Speech rate for the voice, 0.8 to 1.3 in steps of 0.05 (voiceSpeed); 1 is each language's own pace. */
  speed: 1,
  /** -1 chooses the measured speaker for the answer's language; 0-9 keep an explicit choice. */
  naturalVoice: -1,
  /** Typed questions answer silently unless this is on (HeyClicky: typed_turns_respond_with_voice). */
  typedVoice: false,
  /** Which coding agent runs "agent, ..." jobs: auto (Codex, else Claude Code), codex or claude. */
  agentCli: "auto",
  /** Set after the first-run welcome has played once. */
  onboarded: false,
  /** Send every monitor with each question (slower on a local model); default: only the one with the mouse. */
  allScreens: false,
  /** Let screenshots and recordings (and computer-use tools) see OK Filow's windows. Off: they stay private. */
  allowScreenshots: false,
  /** Answer log (question, raw text, visuals, screenshot per answer): opt-in, the only time a screenshot touches disk. */
  answerLog: false,
  /** "Remember things about me" (okfilow-memory.js): off until the user turns it on. */
  memory: false,
  /** Experimental Gemini Computer Use pilot (X-14): off by default. */
  computerUse: false,
  computerUseDriver: "filow",
  /** Its folder; empty means "okfilow-answers" in the app's data folder (see defaultAnswerDir). */
  answerDir: "",
  /** What the user allowed or refused to send outside, per kind and recipient ("ask:openrouter/google"). */
  consent: {},
  /** "Look at my screen" in the panel: "on" or "off" once the user chose; "auto" until then (the setup for this computer decides). */
  seeScreen: "auto",
  /** Recipients whose yes for questions was given while the notice said "no picture of your screen is sent": that yes does not cover a screenshot. */
  askWordsOnly: [],
  /** The shortcut for drawing on the screen. */
  inkKey: INK_KEYS[0],
  /** The shortcut that opens and closes the eye, and the one for Pause/Resume (okfilow-stop.js EYE_KEYS, PAUSE_KEYS; "none" for no shortcut). */
  eyeKey: EYE_KEYS[0],
  pauseKey: PAUSE_KEYS[0],
};

/** The chords the user can hold to talk. */
const HOTKEYS = ["ctrl+alt", "ctrl+shift", "alt+shift", "ctrl+meta"];

/** The stored settings after a change: every field is checked, whatever a window sent. What is not in the patch stays as it was. */
function nextCfg(was, patch) {
  const { consentChanges, ...rest } = patch || {};
  const next = { ...was, ...rest };
  // Windows send their consent changes, merged here into what is stored now (okfilow-outbound.js).
  if (consentChanges !== undefined) next.consent = applyConsentChanges(next.consent, consentChanges);
  if (!HOTKEYS.includes(next.hotkey)) next.hotkey = DEFAULTS.hotkey;
  // FreeLLMAPI is only ever the user's own pick in setup or the panel.
  if (next.provider !== "cloud" && next.provider !== "freellm") next.provider = "local";
  if (!["natural", "cloud", "off"].includes(next.voice)) next.voice = "system";
  // Until the user picks a voice, the natural one speaks as soon as its model is on this PC (status()).
  // A patch that says `voiceChosen: false` in so many words hands the voice back to automatic (the
  // Easy page's "Answer out loud"), even when it names a voice; any other change of voice is a pick.
  next.voiceChosen = patch && patch.voiceChosen === false ? false : next.voiceChosen === true || (!!patch && "voice" in patch);
  const speaker = next.naturalVoice == null ? -1 : Number(next.naturalVoice);
  next.naturalVoice = Number.isFinite(speaker) ? Math.min(9, Math.max(-1, Math.round(speaker))) : -1;
  if (!/^#[0-9a-f]{6}$/i.test(String(next.color))) next.color = DEFAULTS.color;
  next.speed = voiceSpeed(next.speed);
  next.typedVoice = next.typedVoice === true;
  next.onboarded = next.onboarded === true;
  next.allScreens = next.allScreens === true;
  next.allowScreenshots = next.allowScreenshots === true;
  next.seeScreen = seeChoice(next.seeScreen);
  next.askWordsOnly = wordsOnlyList(next.askWordsOnly);
  next.inkKey = keyChoice(next.inkKey, INK_KEYS);
  next.eyeKey = keyChoice(next.eyeKey, EYE_KEYS);
  next.pauseKey = keyChoice(next.pauseKey, PAUSE_KEYS);
  next.answerLog = next.answerLog === true;
  next.memory = next.memory === true;
  if (next.computerUseDriver !== "agent-desktop") next.computerUseDriver = "filow";
  next.computerUse = next.computerUse === true;
  next.answerDir = typeof next.answerDir === "string" ? next.answerDir.slice(0, 500) : "";
  if (!["auto", "codex", "claude"].includes(next.agentCli)) next.agentCli = "auto";
  next.consent = sanitizeConsent(next.consent);
  return next;
}

module.exports = { DEFAULTS, HOTKEYS, nextCfg };
