// Types for window.okFilow (apps/desktop/okfilow-preload.js).
import type { ConsentChanges, ConsentMap, OutboundKind, OutboundSnapshot, Recipient } from "./outbound";
import type { BuddyMark } from "./prompt";
import type { BuddyModel } from "./visuals";
import type { MediaShow } from "./media";
import type { PillAction, PillState } from "./pill";
import type { MemoryFact, ProposedFact } from "./memory";

/** A card in global DIP coordinates, with its photo already fetched (data URL or ""). */
export type OkFilowCard = { x: number; y: number; title: string; text: string; photo: string };
/** "opening": the microphone was asked for and is not open yet (lib/buddy/micOpen.ts); "listening" only once it is. */
export type OkFilowMode = "idle" | "opening" | "listening" | "thinking" | "speaking" | "acting" | "error";

/** apps/desktop/dictation.js status(): settings, the key choices, and what this PC can do. */
export type DictationStatus = {
  enabled: boolean;
  chord: string;
  mode: "hold" | "toggle";
  language: "auto" | "en" | "it" | "ru" | "ro" | "ja";
  insert: "paste" | "copy";
  removeFillers: boolean;
  /** English dictations written out by S1-mini by Superwhisper on this PC (apps/desktop/dictation-cleanup.js). */
  cleanup: boolean;
  cleanupStyle: "casual" | "semi-casual" | "semi-formal" | "formal";
  cleanupLists: boolean;
  /** The model is on this computer and the runtime is in this build. */
  cleanupReady?: boolean;
  cleanupState?: { runtime: boolean; model: boolean; downloading: boolean; pct: number; bytes: number; error: string } | null;
  /** Italian, Russian, Romanian, Japanese: marks and capitals where the recognizer left none (apps/desktop/dictation-punctuate.js). Missing on older builds. */
  punctuate?: boolean;
  punctuateState?: { runtime: boolean; model: boolean; downloading: boolean; pct: number; bytes: number; error: string } | null;
  sound: boolean;
  platform: string;
  chords: Array<{ value: string; label: string }>;
  chordLabel: string;
  talk: string;
  talkLabel: string;
  check: { ok: boolean; conflict: "same" | "overlap" | "invalid" | null; warnings: Array<"altgr" | "layout"> };
  /** False while the keyboard hook is not registered, so the dictation keys do nothing (missing on older builds). */
  hookReady?: boolean;
  canPaste: boolean;
  copyReason: "" | "setting" | "nohook" | "wayland" | "accessibility";
  modelReady: boolean | null;
  /** A screen reader is running: the start and stop tones play whatever the sound setting says. */
  screenReader?: boolean;
};
/** What happened to a dictation (apps/desktop/dictation.js insert()). */
export type DictationResult = { ok: boolean; action: "paste" | "typed" | "copy" | "direct" | "refused" | "none"; reason: string; chars: number };

export type OkFilowStatus = {
  displayCount?: number;
  onBattery?: boolean;
  takeRunning?: boolean;
  wakeWord?: boolean;
  wakeBare?: boolean;
  wakeSensitivity?: "strict" | "balanced" | "sensitive";
  wake?: WakeStatus;
  enabled: boolean;
  hotkey: string;
  /** Answers from: this PC, OpenRouter, or the user's FreeLLMAPI router (lib/freellm.ts). */
  provider: "local" | "cloud" | "freellm";
  /** "natural" = the neural voice that runs on this PC (apps/desktop/tts.js). */
  voice: "natural" | "system" | "cloud" | "off";
  /** -1 or absent: automatic by language. Explicit voices: 0-4 female, 5-9 male. */
  naturalVoice?: number;
  shakeToClose?: boolean;
  showAlways: boolean;
  dictation: boolean;
  color: string;
  speed: number;
  typedVoice: boolean;
  allowScreenshots?: boolean;
  answerDir?: string;
  answerLog?: boolean;
  /** "Remember things about me": off unless the user turned it on. Missing on older builds. */
  memory?: boolean;
  /** Experimental Gemini Computer Use planner (X-14 pilot): off by default. */
  computerUse?: boolean;
  computerUseDriver?: "filow" | "agent-desktop";
  agentCli?: string;
  onboarded?: boolean;
  /** What the user allowed or refused to send outside, per kind and recipient. */
  consent?: ConsentMap;
  /** "Look at my screen": the user's choice, or "auto" while the setup for this computer decides (lib/buddy/sees.ts). Missing on older builds. */
  seeScreen?: "auto" | "on" | "off";
  /** Recipients whose yes for questions was given to the notice that said no screenshot is sent (lib/buddy/sees.ts). */
  askWordsOnly?: string[];
  /** Screen drawing shortcut, available choices and registration state. */
  inkKey?: string;
  inkKeys?: string[];
  inkKeyState?: "ok" | "none" | "taken" | "off";
  /** The eye's shortcut and the one for Pause/Resume (lib/buddy/pill.ts), the choices, and whether Windows accepted them. Missing on older builds. */
  eyeKey?: string;
  pauseKey?: string;
  eyeKeys?: string[];
  pauseKeys?: string[];
  /** "ok", "none" (no shortcut chosen), "taken" (another app has it), "off" (a test run registers none). */
  eyeKeyState?: "ok" | "none" | "taken" | "off";
  pauseKeyState?: "ok" | "none" | "taken" | "off";
  handsFree: boolean;
  dictateChord: string;
  /** Dictation's own settings and checks (apps/desktop/dictation.js). */
  dictationStatus?: DictationStatus;
  hotkeys: string[];
  offline: boolean;
  hook: "hold" | "toggle";
  hookError: string;
  /** macOS: the permission hold-to-talk still needs (apps/desktop/mac-permissions.js); absent or "" elsewhere. */
  hookPermission?: "accessibility" | "inputMonitoring" | "";
  /** Test builds only (FILOW_OKF_QA_MIC_DELAY): the microphone is handed to the panel this many ms late. Absent otherwise. */
  qaMicDelayMs?: number;
  mode: OkFilowMode;
};

export type OkFilowCapture = {
  userInk?: boolean;
  inkOffScreen?: boolean;
  inkAnchor?: { x: number; y: number };
  images: string[];
  /** The id each picture got when it was taken, by index: the answer log saves a picture only by it (a redrawn picture keeps it). */
  pictureIds?: string[];
  /** A digest of each picture outside the taskbar (apps/desktop/okfilow-still.js); only for answers on this PC. */
  still?: string[];
  screens: Array<{ index: number; width: number; height: number; cursor?: boolean }>;
  displays: Array<{ index: number; id: number; bounds: { x: number; y: number; width: number; height: number } }>;
  /** Highlighter strokes the user drew while asking, on the 0-1000 grid of each screen. */
  marked: Array<{ screen: number; points: Array<[number, number]> }>;
  /** Text the user had selected in the focused app when they started talking ("" when none). */
  selected?: string;
  /**
   * What Windows names on each captured screen (name, rectangle on the 0-1000 grid, `screen` = index):
   * apps/desktop/okfilow-uia.js. Sent with the question to Filow's own server only, where points and
   * boxes are put on the real thing (lib/buddy/ground.ts). Absent off Windows or when the read was too slow.
   */
  elements?: Array<{ name: string; type?: string; screen: number; x1: number; y1: number; x2: number; y2: number }>;
  /**
   * "password": no picture was taken for this question (apps/desktop/okfilow-mask.js): on the cloud route
   * a password field had focus and could not be blacked out. The question goes with words only.
   */
  held?: "password";
  /** Why the picture must not leave this PC (a reason, e.g. "timeout"): the panel holds it when the route does. */
  holdIfLeaves?: string;
};

type Off = () => void;
export type WakeStatus = { enabled: boolean; listening: boolean; error: string; phase: string; count: number; testing: boolean; legacyPhrase?: boolean; prefixFallback?: Record<string, boolean>; recordings: number; negatives?: number; verification?: Record<string, { total: number; recognised: number; negatives: number; negativeAccepts: number }>; trained: boolean; notice: { bytes: number; source: string; licence: string } };
export type WakeAction = "status" | "off" | "setup" | "enable" | "sample" | "negative" | "train" | "delete" | "test" | "error";
export type WakeApi = { wakeAction?(action: WakeAction, data?: unknown): Promise<WakeStatus> };

/** The natural voice on this PC: is its model here, and can this PC carry it. */
export type OkFilowTtsStatus = {
  installed: boolean;
  state: "idle" | "downloading" | "extracting" | "ready" | "error";
  /** Download progress 0-100 (what is already on disk when a download was interrupted). */
  pct: number;
  error: string;
  sizeBytes: number;
  voices: number;
  /** "system" when this PC cannot carry the model; `reason` says why. */
  mode: "natural" | "system";
  level: "standard" | "light" | "";
  reason: "" | "lowMemory" | "fewCores" | "slow";
};
/** `text`: the words of the piece (absent on older desktop builds), so the voice can tell how far it got. */
export type OkFilowTtsChunk = { id: number; seq: number; last: boolean; samples: Float32Array; sampleRate: number; pause: number; text?: string; leadMs?: number };
export type OkFilowTtsReply =
  | { ok: true; cancelled: boolean; chunks: number; sent: number; level: string }
  | { ok: false; reason: "notInstalled" | "lowMemory" | "fewCores" | "slow" | "failed"; error?: string };

/** A background "agent, ..." job (apps/desktop/okfilow-agents.js). */
export type OkFilowJob = {
  id: string;
  title: string;
  task: string;
  cli: "codex" | "claude";
  dir: string;
  status: "running" | "done" | "failed" | "stopped";
  startedAt: string;
  finishedAt?: string;
  summary: string;
  artifacts: string[];
};
/** The agent was not started: the user has not said yes to the maker of the CLI that would run it. */
export type OkFilowAgentConsent = { needsConsent: { kind: "agent"; recipient: Recipient; cli: string } };
/** A settings change. Consent goes as `consentChanges` (merged by main), never as a whole map. */
export type OkFilowPatch = Partial<Omit<OkFilowStatus, "consent">> & { consentChanges?: ConsentChanges };
export type FirstPieceTiming = { length: number; cut: import("./progressive").PieceCut };

export type OkFilowBridge = {
  wakeAction?: WakeApi["wakeAction"];
  wakeFeed?(samples: Float32Array): void | Promise<void>;
  wakeIndicator?(): void;
  onWake?(fn: (s: WakeStatus) => void): Off;
  onWakeDetected?(fn: (carry: Float32Array) => void): Off;
  accessPassword: string;
  sessionUrl: string;
  whenStarted?(): Promise<void>;
  onShortcutDown?(fn: () => void): Off;
  status(): Promise<OkFilowStatus>;
  configure(patch: OkFilowPatch): Promise<OkFilowStatus>;
  /** `images: false` ("Look at my screen" is off): no picture of the screen is taken; `images` comes back empty. */
  beginQuestion(): Promise<{ previous: number; started: number }>;
  capture(opts?: { preview?: boolean; images?: boolean; questionWindow?: { previous: number; started: number } }): Promise<OkFilowCapture>;
  /** The local model's programs below normal priority until the question is sent, or back (Windows; apps/desktop/okfilow-uia.js). */
  modelPriority?(low: boolean): Promise<number>;
  setMode(mode: OkFilowMode, extra?: Record<string, unknown>): Promise<void>;
  level(v: number): void;
  text(t: string): void;
  point(points: Array<{ x: number; y: number; label: string }>, avoid?: { left: number; top: number; right: number; bottom: number }[]): void;
  /**
   * Marks already in global DIP coordinates; each overlay draws the ones on its display. `from`
   * (Resume after Stop): the first `from` marks were drawn before the stop and are shown as they were.
   */
  draw(marks: BuddyMark[], from?: number, avoid?: { left: number; top: number; right: number; bottom: number }[]): void;
  /** Overlay -> main: one finished highlighter stroke, in overlay-local coordinates. */
  stroke(points: Array<[number, number]>): void;
  /** Panel -> overlays: explanation cards (global DIP). */
  cards(list: OkFilowCard[]): void;
  /** Panel -> overlays: pictures, animations, videos and the slide (lib/buddy/media.ts), global DIP; null takes them away. Absent in an older desktop build. */
  media?(show: MediaShow | null): void;
  onMedia?(fn: (show: MediaShow | null) => void): Off;
  /** Any OK Filow page -> main: "reset layout": every moved or resized item back where OK Filow puts it (lib/buddy/layout-move.ts). */
  resetLayout?(): void;
  onResetLayout?(fn: () => void): Off;
  /** Main -> overlays: where the 3D model window is, in this overlay's coordinates (null: none), so the bubble keeps off it. */
  onModelBounds?(fn: (r: { left: number; top: number; right: number; bottom: number } | null) => void): Off;
  /** Model window -> main: move the window by dx, dy, or resize it by dw, dh (its drag handle, its grip, arrow keys); kept on screen. */
  modelMove?(d: { dx: number; dy: number; dw?: number; dh?: number; done?: boolean }): void;
  /** Resting bounds of the status pill on this display, used to place the drawing toolbar. */
  inkObstacles?(rects: Array<{ left: number; top: number; right: number; bottom: number }>): void;
  /** Overlay -> main: where its pictures and slide are (overlay CSS px); main lets clicks through everywhere else (apps/desktop/okfilow-hit.js). */
  overlayRects?(rects: Array<{ bubble?: true; left: number; top: number; right: number; bottom: number; hit?: { left: number; top: number; right: number; bottom: number } }>): void;
  /** Panel -> main: open the 3D model window with this model. */
  showModel(model: BuddyModel): void;
  /** Model window -> main: loaded, send me the model. */
  modelReady(): void;
  /** Overlay -> main: my listeners are registered, send me the current state. */
  overlayPainted?(mode: "opening" | "listening"): void;
  overlayReady(): void;
  closeModel(): void;
  /** Model window -> main: on a part of the model or dragging it (main also takes the mouse over modelRects). */
  modelHover?(active: boolean): void;
  /** Model window -> main: where its tools and labels are (window CSS px); main makes them take clicks under the real cursor (apps/desktop/okfilow-hit.js). */
  modelRects?(rects: Array<{ left: number; top: number; right: number; bottom: number; hit?: { left: number; top: number; right: number; bottom: number } }>): void;
  /** Model window -> panel (through main): ask OK Filow about a clicked part. */
  askAbout(text: string): void;
  /** Whiteboard tutor (docs/whiteboard/SPEC.md). Absent in a desktop build older than the whiteboard. */
  showWhiteboard?(topic: string): void;
  whiteboardReady?(): void;
  closeWhiteboard?(): void;
  onWhiteboard?(fn: (topic: string) => void): Off;
  /** Puts dictated text where the focus is (typed, pasted or only copied; see DictationResult). */
  /** `phrase`: one phrase of a hands-free dictation (it follows the phrases typed before it). */
  typeText(text: string, language?: string, phrase?: boolean): Promise<DictationResult>;
  handsFreeOff(): void;
  agents: {
    /** Starts a job when the text is an "agent, ..." request; resolves null otherwise, offline in Offline mode, or needsConsent when the user must agree first. */
    start(text: string, context?: string): Promise<OkFilowJob | OkFilowAgentConsent | { offline: true } | null>;
    list(): Promise<OkFilowJob[]>;
    stop(id: string): Promise<OkFilowJob[]>;
    remove(id: string): Promise<OkFilowJob[]>;
    open(path: string): Promise<string>;
    onChange(fn: (jobs: OkFilowJob[]) => void): Off;
    onDone(fn: (job: OkFilowJob) => void): Off;
  };
  /** "Going outside": report each send carrying the user's content; main shows it on the pointer and the panel. */
  outbound?: {
    begin(id: string, kind: OutboundKind, names: string[]): void;
    end(id: string, opts?: { cancel?: boolean }): void;
    onChange(fn: (s: OutboundSnapshot) => void): Off;
    /** Panel -> main: my listener is registered, send me what is going out right now. */
    ready(): void;
  };
  /** A first-send notice is open (main shows the panel and keeps it) or closed. */
  notice?: { open(): void; close(): void };
  hidePanel(): void;
  clearVisuals(): void;
  answerLog(entry: { question: string; raw: string; visuals: unknown; images: string[]; pictureIds?: string[]; svg?: string }): Promise<string>;
  pickAnswerDir(): Promise<OkFilowStatus>;
  openAnswers(): Promise<boolean>;
  deleteAnswers(): Promise<number>;
  /** A provider refused the account (lib/buddy/providerError.ts): open the keys file; log the details. Absent in an older desktop build. */
  openKeys?(): Promise<boolean>;
  logProblem?(text: string): void;
  /** The panel held a picture that would leave this PC (shot.holdIfLeaves); the shell logs it. */
  pictureHeld?(why: string): void;
  /** "Remember things about me" (apps/desktop/okfilow-memory.js). Absent in an older desktop build. */
  memory?: {
    list(): Promise<MemoryFact[]>;
    /** Off: an empty list. */
    recall(question: string): Promise<MemoryFact[]>;
    /** Off, or nothing allowed: an empty list. The desktop decides what may be kept, whatever is proposed. */
    learn(question: string, facts: ProposedFact[]): Promise<MemoryFact[]>;
    remove(id: string): Promise<MemoryFact[]>;
    clear(): Promise<MemoryFact[]>;
  };
  /** Experimental Gemini Computer Use pilot (X-14). */
  computerUse?: {
    asset?(op: "status" | "install" | "remove"): Promise<{ available: boolean; installed: boolean; bytes: number; sha256: string } | null>;
    start(task: string, targetHwnd?: number): Promise<{ ok: boolean; reason?: string; needsConsent?: { kind: "computeruse"; recipient: Recipient } }>;
    stop(reason?: string): Promise<boolean>;
    confirm(answer: { nonce: string; confirmed: boolean; clicked: boolean }): void;
    onState(fn: (s: { active: boolean; mode: OkFilowMode; intent: string; step?: number; maxSteps?: number; targetExe?: string; stopped?: boolean }) => void): Off;
    onConfirm(fn: (req: { nonce: string; category: string; explanation: string; intent: string; action: string; targetExe: string; targetTitle: string } | null) => void): Off;
  };
  /** Stop the answer in progress (the Stop button, Escape). Main tells the panel through onStop. Absent in a desktop build older than Stop. */
  stopAnswer?(source?: "button" | "panel"): void;
  onStop?(fn: (p: { source?: string } | undefined) => void): Off;
  /**
   * Overlay -> main: the pointer is on (or off) a control of the pill or the answer bubble, so this
   * overlay takes the mouse meanwhile. `onBubble`: it is on the bubble, which then stays.
   */
  overlayHover?(on: boolean, onBubble?: boolean): void;
  /** Overlay -> main: the bubble's close button. Main closes the bubble on every overlay (onBubbleClose). Absent in a desktop build older than it. */
  bubbleOpen?(): Promise<boolean>;
  closeBubbleByVoice?(): void;
  detachBubble?(generation: number): void;
  closeBubble?(): void;
  /** Panel or overlay -> main: put the answer on the clipboard (pages have no clipboard permission). False when refused. Absent in a desktop build older than it. */
  copyAnswer?(text: string): Promise<boolean>;
  /** Main -> overlays: the bubble goes away now (its time is up, Escape, its close button). */
  onBubbleClose?(fn: (why: string | undefined) => void): Off;
  /** Panel -> main -> overlays: the voice is on this sentence of the text in the bubble (lib/buddy/turn.ts sentenceParts). */
  spoken?(index: number): void;
  onSpoken?(fn: (index: number) => void): Off;
  /** A control of the pill was used (a click on an overlay): main passes it to the panel, which acts. Absent in a desktop build older than the pill's controls. */
  control?(action: PillAction): void;
  /** Main -> panel: a control of the pill or a shortcut ("key") asks for this. */
  onControl?(fn: (p: { action: PillAction; source?: string } | undefined) => void): Off;
  /** Panel -> main -> overlays: what the pill shows now. */
  pill?(state: PillState): void;
  onPill?(fn: (s: PillState) => void): Off;
  /** Test builds only: a key for the gestures, or "eye" / "pause" for the two shortcuts. */
  qaKey?(type: "down" | "up", key: string): void;
  /**
   * Wall times, counts and the cut of the first speech piece for the desktop timing log.
   */
  timings?(payload: { run: number | string; kind: "voice" | "typed" | "warm"; end: string; voiceSkip?: string; firstPiece?: FirstPieceTiming; marks: Record<string, number> }): void;
  /**
   * How long the microphone took to open: "live" (open, being listened to), "late" (it opened after the
   * wait was abandoned and was closed at once), "waiting" (abandoned, still not open). `fallback`: the
   * saved microphone is not connected, the default one was opened. Main logs the slow ones and keeps the
   * numbers for Report a problem (apps/desktop/okfilow-mic.js). Absent in a desktop build older than it.
   */
  micOpened?(payload: { ms: number; state: "live" | "late" | "waiting"; fallback: boolean }): void;
  press(): void;
  release(): void;
  /** `handsFree`: a dictation with the keys up, typed phrase by phrase until the keys are pressed once more. */
  onPress(fn: (p: { purpose: "talk" | "dictate"; handsFree?: boolean; upgrade?: boolean } | undefined) => void): Off;
  /** `at`: when the keys went up, on main's clock (the speed baseline's t0). */
  onRelease(fn: (p: { purpose: "talk" | "dictate" | null; at?: number; phase?: "keyUp" | "tailEnd" } | undefined) => void): Off;
  onCancel(fn: (p: { purpose: "talk" | "dictate" | null } | undefined) => void): Off;
  onConfig(fn: (s: OkFilowStatus) => void): Off;
  onMode(fn: (s: { mode: OkFilowMode; error?: string }) => void): Off;
  /** `sees`: this question took the screen with it; `stopped`: the user stopped the answer. */
  onState(fn: (s: { mode: OkFilowMode; error?: string; purpose?: string; sees?: boolean; stopped?: boolean; bubbleDismissed?: boolean }) => void): Off;
  onCursor(fn: (p: { x: number; y: number } | null, detachedHere?: boolean | null, generation?: number) => void): Off;
  onLevel(fn: (v: number) => void): Off;
  onText(fn: (t: string) => void): Off;
  onPoint(fn: (points: Array<{ x: number; y: number; label: string }>, avoid?: { left: number; top: number; right: number; bottom: number }[]) => void): Off;
  onDraw(fn: (marks: (BuddyMark & { done?: boolean })[], avoid?: { left: number; top: number; right: number; bottom: number }[]) => void): Off;
  /** The screen changed under the drawing (click, key, app switch): wipe it. */
  onClear(fn: () => void): Off;
  onCards(fn: (list: OkFilowCard[]) => void): Off;
  onModel(fn: (model: BuddyModel) => void): Off;
  onAskText(fn: (text: string) => void): Off;
  /** How many paired phones' questions wait in the desktop app's inbox (0 during a slide show): the badge, never their text. Absent in an older desktop build. */
  onPhoneCount?(fn: (count: unknown) => void): Off;
  phoneCount?(): Promise<unknown>;
  /** The presenter opened the badge: the oldest waiting question ({ key, text, device, peer, fp }), or null (lib/buddy/phoneAsk.ts phonePrompt). */
  phoneOpen?(): Promise<unknown>;
  /** The question on screen left the inbox (its device was revoked or lost the right to ask): its key. */
  onPhoneWithdraw?(fn: (key: unknown) => void): Off;
  /** The presenter answered the notice for a phone's question: yes, no (Ignore or timed out), or dropped unseen. */
  phoneAskDone?(key: string, outcome: "yes" | "no" | "dropped"): void;
  /** The answer to a question an assistant on this PC asked; null: it failed or was stopped. */
  assistantAnswer?(key: string, text: string | null): void;
  /** Main -> overlays: wipe the user's highlighter strokes (cancelled ask). */
  onStrokes(fn: (s: unknown[]) => void): Off;
  onHandsFree(fn: (on: boolean) => void): Off;
  onQuickAsk(fn: () => void): Off;
  onLessonEntry?(fn: (turn: string) => void): Off;
  preparedBoard?(): Promise<boolean> | false;
  lessonDraft?(turn: string, words: string): Promise<boolean>;
  onLessonEnd?(fn: () => void): Off;
  /** First run: where the tray icon is (global DIP), or null. */
  onWelcome(fn: (tray: { x: number; y: number } | null) => void): Off;
  stt: {
    status(): Promise<{ ready: boolean }>;
    warm?(): Promise<boolean>;
    start(language: string, fromPanelButton?: boolean): Promise<unknown>;
    feed(samples: Float32Array): void;
    stop(): Promise<unknown>;
    onResult(fn: (r: { partial: string; committed: string; error?: string }) => void): Off;
  };
  /** Absent in a desktop build older than the natural voice. */
  tts?: {
    status(): Promise<OkFilowTtsStatus>;
    /** The click is the consent: fetches the voice model (resumes a partial download). */
    download(): Promise<OkFilowTtsStatus>;
    /** Deletes the voice completely (a download in flight is stopped first); `freedBytes` from desktop 0.9.35. */
    remove(): Promise<OkFilowTtsStatus & { freedBytes?: number }>;
    /** Stops the download; what was fetched so far is deleted. Absent in desktop builds before 0.9.35. */
    stopDownload?(): Promise<OkFilowTtsStatus>;
    /** Loads the model ahead of the answer. */
    warm(): Promise<boolean>;
    speak(req: { id: number; text: string; lang: string; voice?: number; speed?: number; labels?: string[] }): Promise<OkFilowTtsReply>;
    cancel(id?: number): Promise<void>;
    played(info: { id: number; seconds: number; interrupted: boolean; state: string }): void;
    onChunk(fn: (c: OkFilowTtsChunk) => void): Off;
    onStatus(fn: (s: OkFilowTtsStatus) => void): Off;
  };
};

export function okFilowBridge(): OkFilowBridge | null {
  if (typeof window === "undefined") return null;
  return ((window as unknown as { okFilow?: OkFilowBridge }).okFilow) ?? null;
}

/**
 * The slice of the same IPC surface the main window gets (window.filow.okFilow, apps/desktop/preload.js):
 * Filow Settings shows OK Filow's main switches; the full list stays in the panel.
 */
export type OkFilowSettingsBridge = Pick<OkFilowBridge, "status" | "configure" | "wakeAction"> & {
  openPanel(): void;
  /** Opens the whiteboard window; false when OK Filow is not running. Absent in a desktop build older than this entry. */
  showWhiteboard?(): Promise<boolean>;
  /**
   * The "OK Filow" button of the main window: the panel the type-to-ask key opens, ready for a typed
   * question, next to `at` (the button, in page pixels). "off": OK Filow is switched off, nothing opened;
   * "unavailable": OK Filow is not running. Absent in a desktop build older than this entry.
   */
  openAsk?(at?: { x: number; y: number }): Promise<"open" | "off" | "unavailable">;
  /**
   * A question typed on a paired phone (lib/buddy/phoneAsk.ts), into OK Filow's inbox (shown as a count
   * until the presenter opens it). "busy": this device already has one waiting, is cooling down after an
   * ignore, or the inbox is full; "blocked": ignored too often, its right to ask is being switched off.
   */
  askFromPhone?(payload: { text: string; device: string; id: string; peer: string }): Promise<"asked" | "off" | "busy" | "bad" | "blocked" | "unavailable">;
  /** The pairing ids that may ask now (the devices list): the others' questions leave the inbox. */
  phoneAskers?(ids: string[]): void;
  /** The desktop app switched a phone's right to ask off (ignored three times in a row). */
  onPhoneAskOff?(fn: (id: string) => void): Off;
};

export function okFilowSettingsBridge(): OkFilowSettingsBridge | null {
  return (globalThis as { filow?: { okFilow?: OkFilowSettingsBridge } }).filow?.okFilow ?? null;
}
/** Joins the committed sherpa text and the live partial into the question. */
export function joinTranscript(committed: string[], partial: string): string {
  return [...committed, partial].map((s) => s.trim()).filter(Boolean).join(" ").replace(/\s{2,}/g, " ").trim();
}
