"use client";
import { createSpokenPictures, pictureLanguage, questionHold, SENT_MS, settlePicture, startSpokenPicture, type SpokenPicture } from "@/lib/buddy/spoken-picture";
import { createIdleRead } from "@/lib/buddy/idle-read";
import { panelInkStatus, panelMarkWindow } from "./ink";
import { centeredRms, createMicMeter } from "../../../../../packages/core/src/mic-meter";
// OK Filow panel: settings + the "brain" (hold-to-talk -> speech-to-text on this PC ->
// screenshots -> /api/buddy/ask streamed -> voice + pointing). Lives in a hidden desktop window.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLang } from "@filow/ui";
import { createPanelWarmup, idleForWarmup, warmQuestionVoice } from "@/lib/buddy/panel-warmup";
import { createWakeCapture } from "@/lib/buddy/wake";
import { floatMicNode, openSelectedMic } from "@filow/stt";
import { abandonedNote, createHoldRelease, emptyRecordingNote, micNoteText, openMicrophone, type MicOpening } from "@/lib/buddy/micOpen";
import { isBubbleCloseCommand } from "@/lib/buddy/close-command";
import { waitForTranscript } from "@/lib/buddy/transcript-tail";
import { joinTranscript, okFilowBridge, type OkFilowBridge, type OkFilowCapture, type OkFilowCard, type OkFilowJob, type OkFilowMode, type OkFilowStatus } from "@/lib/buddy/bridge";
import { drawingSvg, type BuddyModel } from "@/lib/buddy/visuals";
import { createSpeaker } from "@/lib/buddy/voice";
import { cloudVoiceAudio } from "@/lib/buddy/cloudVoice";
import { modelOffer, readAgain, type ReadFor, type Ready } from "@/lib/buddy/modelOffer";
import { createProblemReporter, plainError, practiceFailure, problemText, type ProviderProblem } from "@/lib/buddy/providerError";
import { t as coreText } from "@filow/core";
import { answerTarget, asksWhere, pointFromAnswer } from "@/lib/buddy/ground";
import { markToDisplay, parseBuddyAnswer, pointToDisplay, type BuddyTurn } from "@/lib/buddy/prompt";
import { missingVoiceNotice, okfText, OLLAMA_STOPPED_ANSWER, type OkfKey } from "@/lib/buddy/text";
import { dictationText, pasteKeys, type DictationKey } from "@/lib/dictation/text";
import { playCue } from "@/lib/dictation/cue";
import { createPhraseFlow, type PhraseFlow } from "@/lib/dictation/handsfree";
import { burnStrokes, createVad, describeMarked } from "@/lib/buddy/listen";
import { askRoute, askRouteRecipient, changesStored, leavesThisPc, consentKey, FREELLM_ID, joinNames, localAnswersLabel, localNames, localServer, MEMORY_CONSENT_HEADER, voiceRoute, whoPhrase, type BuddyRecipients, type NoticeRequest, type OutboundSnapshot, type Recipient } from "@/lib/buddy/outbound";
import { learnFacts } from "@/lib/buddy/memory";
import { MemorySettings } from "./memory-settings";
import { FREELLM_DOWNLOAD_URL, freellmCodeOf, localizeFreeLlmError } from "@/lib/freellm";
import { FreeLlmPanelNotes } from "./freellm-notes";
import { createOutboundController, type OutboundController } from "@/lib/buddy/outboundClient";
import { ConsentList, OutboundNotice, OutboundPill } from "../outbound-ui";
import { markSentence, markTime, markVoiceSkipped, perfSignal, sendTimings, type AnswerTiming } from "./timings";
import { VoiceSettings } from "./voice-settings";
import { requestLanguage } from "@/lib/buddy/lang";
import { getSetupPreference } from "@/lib/prefs";
import { createAnswerTurn, joinContinuation, resumePlan, sentenceParts, splitSentences } from "@/lib/buddy/turn";
import { reportSpokenSentence, createProgressiveSpeech, moreFollows, type ProgressiveSpeech } from "@/lib/buddy/progressive";
import { reopenAfterSpeech } from "@/lib/buddy/reopen";
import { asksAboutScreen, screenQuestionAction, askSees, eyeToggle, screenLeaves, screenYesMissing, seesScreen, slowToSee, stillSees, wordsOnlyAfterYes, type LocalScreenMode } from "@/lib/buddy/sees";
import { keyLabel, type PillAction } from "@/lib/buddy/pill";
import { createPausableClock, marksBegun } from "@/lib/buddy/motion";
import { drawingStarts, markSentences, marksReleased } from "@/lib/buddy/marks-sync";
import { avoidRects, elementRects, markTarget, snapMarks, type PlainRect } from "@/lib/buddy/snap";
import { wantsDrawing } from "@/lib/buddy/visuals";
import { drawTaskFor } from "@/lib/buddy/drawModels";
import { photoOnly } from "@/lib/buddy/photo";
import { MAX_GALLERY, ownMedia, type MediaItem, type MediaShow } from "@/lib/buddy/media";
import { lookUpMedia } from "@/lib/buddy/mediaClient";
import { AnswerControls, KeyChoice, SeeScreenSwitch } from "@/components/okfilow/controls";
import { CopyAnswer } from "@/components/okfilow/copy-answer";
import { ElapsedTime } from "@/components/okfilow/elapsed-time";
import { RecentQuestions } from "@/components/okfilow/recent-questions";
import { SpeedHistory } from "@/components/okfilow/speed-history";
import { clearSpeed, noSpeed, readSpeed, subscribeSpeed } from "@/lib/buddy/speed";
import { recentQuestions } from "@/lib/buddy/recent";
import { whiteboardTopic } from "@/lib/whiteboard/client";
import { lessonText } from "@/lib/whiteboard/water-cycle";
import { askPlan, askTextQuestion, lastPresenterAnswer, phoneCount, phoneLabel, phoneNoticeFree, phonePrompt, phoneTurns, presenterHistory, panelQuestion, wordsOnly, type AskSource } from "@/lib/buddy/phoneAsk";
import "../okfilow.css";

const HISTORY_KEY = "okfilow.history.v1";
const COLORS = ["#ffb600", "#3380ff", "#ff4d6d", "#2ecc71", "#b06cff", "#ffffff"];
type Purpose = "talk" | "dictate" | "handsfree";
/** Why the words were only copied, in plain words (an administrator window, no text box, keys refused). */
const copiedKey = (reason: string): DictationKey => (reason === "elevated" ? "copiedElevated" : reason === "nofocus" ? "copiedNoFocus" : reason === "blocked" ? "copiedBlocked" : "copied");

function loadHistory(): BuddyTurn[] {
  try {
    const v = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => x && (x.role === "user" || x.role === "assistant") && typeof x.text === "string").slice(-12) : [];
  } catch { return []; }
}
/** What a phone's question "captures": nothing (askPlan: no screenshot, no screen list, no selection). */
const NO_CAPTURE: OkFilowCapture = { images: [], screens: [], displays: [], marked: [], selected: "" };
/** A phone's question the presenter opened and did not answer counts as ignored after this long. */
const PHONE_NOTICE_MS = 60_000;
function saveHistory(h: BuddyTurn[]) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(h.slice(-12))); } catch { /* storage off: memory only */ }
}

const HOTKEY_LABEL: Record<string, string> = { "ctrl+alt": "Ctrl + Alt", "ctrl+shift": "Ctrl + Shift", "alt+shift": "Alt + Shift", "ctrl+meta": "Ctrl + Win" };

export default function OkFilowPanel() {
  const lang = useLang();
  const t = useCallback((k: OkfKey) => okfText(lang)(k), [lang]);
  const dictT = useCallback((k: DictationKey, vars?: Record<string, string>) => dictationText(lang, k, vars), [lang]);
  /** The language the recognizer listened in for this dictation (for the filler words). */
  const spoken = useRef("");
  const [bridge, setBridge] = useState<OkFilowBridge | null>(null);
  const [status, setStatus] = useState<OkFilowStatus | null>(null);
  const [mode, setModeState] = useState<OkFilowMode>("idle");
  const [heard, setHeard] = useState("");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  /** The last error was "FreeLLMAPI is not running": its download link shows under it. */
  const [freeDown, setFreeDown] = useState(false);
  const [typed, setTyped] = useState("");
  const [appStarted, setAppStarted] = useState(false);
  const [sttReady, setSttReady] = useState<boolean | null>(null);

  const history = useRef<BuddyTurn[]>([]);
  /** The presenter's last questions, listed with "Ask again" (shown again after every save of the history). */
  const [recent, setRecent] = useState<string[]>([]);
  /** The last answers' speed, stage by stage (numbers only), for the bars under the recent questions. */
  const speed = useSyncExternalStore(subscribeSpeed, readSpeed, noSpeed);
  const purpose = useRef<Purpose>("talk");
  const handsFree = useRef(false);
  const [handsFreeOn, setHandsFreeOn] = useState(false);
  const vad = useRef<ReturnType<typeof createVad> | null>(null);
  // Hands-free dictation (issue #2): the next dictation types phrase by phrase (set by the press), the
  // flow that decides when, and the phrases being typed, one after the other.
  const dictHandsFree = useRef(false);
  const flow = useRef<PhraseFlow | null>(null);
  const typing = useRef<Promise<unknown>>(Promise.resolve());
  /** Goes up when a dictation is cancelled or fails: phrases still queued from before are not typed. */
  const typingRun = useRef(0);
  const micTick = useRef<(level: number, now: number) => void>(() => {});
  // Start/stop can cross: a release while the mic is still opening is remembered and applied after.
  const starting = useRef(false);
  const pendingStop = useRef<boolean | null>(null);
  /** A stop is finishing (decoding, typing); a press meanwhile waits in queuedStart. */
  const stopping = useRef(false);
  const queuedStart = useRef<Purpose | null>(null);
  /** That press holds the question key. */
  const queuedHold = useRef(false);
  const shouldStopOnRelease = useMemo(createHoldRelease, []);
  const session = useRef(0);
  const typeBox = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState("");
  const [jobs, setJobs] = useState<OkFilowJob[]>([]);
  const committed = useRef<string[]>([]);
  const partial = useRef("");
  const audio = useRef<{ ctx: AudioContext; stream: MediaStream; node: ReturnType<typeof floatMicNode> } | null>(null);
  const panelMic = useRef(false);
  const lessonTurn = useRef<string | null>(null);
  const [lessonEntry, setLessonEntry] = useState(false);
  const lessonCapture = useRef<{ turn: string; session: number; send: boolean } | null>(null);
  /** The microphone being opened right now (lib/buddy/micOpen.ts), and how long this recording's took to open. */
  const micOpening = useRef<MicOpening<MediaStream> | null>(null);
  const micOpenMs = useRef<number | null>(null);
  const run = useRef(0);
  /** The speed baseline: marks taken before the answer has a run (microphone, release, recognizer), then the answer's own. */
  const pendingMarks = useRef<Record<string, number> | null>(null);
  const timing = useRef<AnswerTiming | null>(null);
  /** A visual of turn `id` reached the screen: its first is the `mark`; after a Stop it is counted as one that should not have come. */
  const noteVisual = useCallback((id: number) => {
    const tm = timing.current;
    if (!tm || tm.run !== id) return;
    if (tm.ended === "stopped") tm.marks.afterStop = (tm.marks.afterStop ?? 0) + 1;
    else markTime(tm, "mark");
  }, []);
  const asking = useRef<AbortController | null>(null);
  // The answer in progress, so it can be stopped (lib/buddy/turn.ts), and whether the one on screen was.
  const turn = useRef(createAnswerTurn());
  const [stopped, setStopped] = useState(false);
  const modeRef = useRef<OkFilowMode>("idle");
  modeRef.current = mode;
  // Pause and Resume (docs/okfilow/PILL.md): the answer in progress is paused; a stopped one can be carried on.
  const [paused, setPaused] = useState(false);
  /** Goes up with every question: the timer beside Stop starts again at 0:00 even when Stop never went away. */
  const [answerNo, setAnswerNo] = useState(0);
  const pausedRef = useRef(false);
  const [resumable, setResumable] = useState(false);
  /** Goes up when an answer taught OK Filow something ("Remember things about me"): the list is read again. */
  const [learned, setLearned] = useState(0);
  /** A provider refused the account (lib/buddy/providerError.ts): the plain sentence, shown once per session with the button to the keys. */
  const [problem, setProblem] = useState("");
  const [recovery, setRecovery] = useState<NonNullable<ReturnType<typeof practiceFailure>>["kind"] | "mic" | null>(null);
  const problemWords = useRef({ t, lang });
  problemWords.current = { t, lang };
  const reportProblem = useRef<(raw: string) => ProviderProblem | null>(null as unknown as (raw: string) => ProviderProblem | null);
  if (!reportProblem.current) {
    reportProblem.current = createProblemReporter({
      log: (raw) => okFilowBridge()?.logProblem?.(raw),
      show: (text) => setProblem(text),
      text: (p) => problemText(p, problemWords.current.t, coreText("menu.editEnv", problemWords.current.lang)),
    });
  }
  /** The clock the answer's marks are drawn on: it stands still during a pause, like the overlay's. */
  const drawClock = useRef(createPausableClock());
  /** The answer in progress: whether it is read aloud, its language, and its marks (for a Resume after Stop). */
  // `voice`: the answer's speech queue (lib/buddy/progressive.ts), which knows how far the user heard it.
  // `marks`: the marks sent to the overlay, `starts`: when each began on the drawing clock (lib/buddy/marks-sync.ts).
  // `gate` (an answer read aloud): all its marks, the sentence each belongs to, and the sentence the voice is on;
  // a mark is sent when the voice starts its sentence.
  const answerCtx = useRef<{ id: number; typed: boolean; lang?: string; speaking: boolean; voiceNotice?: string; marks: Parameters<OkFilowBridge["draw"]>[0]; starts: number[]; spoken?: number; avoid?: PlainRect[]; voice?: ProgressiveSpeech; gate?: { list: Parameters<OkFilowBridge["draw"]>[0]; at: number[]; spoken: number; avoid: PlainRect[] } } | null>(null);
  /** Sends marks to the overlays for the answer in progress, keeping when each began (a Stop keeps those). */
  const sendMarks = useCallback((list: Parameters<OkFilowBridge["draw"]>[0], from = 0, avoid?: PlainRect[]) => {
    okFilowBridge()?.draw(list, from, avoid);
    const ctx = answerCtx.current;
    if (!ctx) return;
    const { starts } = drawingStarts(ctx.marks.length ? { list: ctx.marks, starts: ctx.starts } : null, list, drawClock.current.at(performance.now()), from);
    ctx.marks = list;
    ctx.avoid = avoid;
    ctx.starts = starts;
  }, []);
  /** The marks whose sentence the voice has reached go to the overlay (each after the ones before it). */
  const releaseMarks = useCallback(() => {
    const ctx = answerCtx.current;
    const g = ctx?.gate;
    if (!ctx || !g) return;
    const n = marksReleased(g.at, g.spoken);
    if (n > ctx.marks.length) sendMarks(g.list.slice(0, n), 0, g.avoid);
  }, [sendMarks]);
  const releaseRef = useRef(releaseMarks);
  releaseRef.current = releaseMarks;
  /** What a Resume of the stopped answer needs beyond the offer itself (lib/buddy/turn.ts); `heard`: sentences heard whole. */
  const resumeInfo = useRef<{ typed: boolean; lang?: string; left: string; heard: number; marks: Parameters<OkFilowBridge["draw"]>[0]; from: number; avoid?: PlainRect[] } | null>(null);
  // "Look at my screen": what the setup for this computer picked (until the user chooses), and whether the question being answered took the screen.
  const [localScreen, setLocalScreen] = useState<LocalScreenMode>(null);
  const localScreenRef = useRef<LocalScreenMode>(null);
  localScreenRef.current = localScreen;
  type ScreenRoute = "local" | "freellm";
  const [chooseScreenRoute, setChooseScreenRoute] = useState<((route: ScreenRoute | null) => void) | null>(null);
  const screenDialog = useRef<HTMLElement>(null);
  useEffect(() => { if (chooseScreenRoute) screenDialog.current?.focus(); }, [chooseScreenRoute]);
  const [freeScreenReady, setFreeScreenReady] = useState(false);
  const screenLookup = useRef<{ preference: string; result: Promise<LocalScreenMode> } | null>(null);
  const readLocalScreen = useCallback(() => {
    const preference = getSetupPreference();
    if (screenLookup.current?.preference === preference) return screenLookup.current.result;
    const result = (async () => {
      const res = await fetch(`/api/buddy/screen?setup=${encodeURIComponent(preference)}`, { headers: await engineHeadersRef.current() });
      const mode = res.ok ? ((await res.json()) as { local?: LocalScreenMode }).local ?? null : null;
      if (screenLookup.current?.preference === preference) setLocalScreen(mode);
      return mode;
    })().catch(() => null);
    screenLookup.current = { preference, result };
    void result.then(mode => { if (!mode && screenLookup.current?.result === result) screenLookup.current = null; });
    return result;
  }, []);
  const pictures = useRef(createSpokenPictures());
  const cancelPreview = useCallback(() => pictures.current.cancel(), []);
  const idleRead = useRef(createIdleRead());
  /** The language found for the presenter's last question of this session. */
  const askedLanguage = useRef<{ ui: string; said: string | null } | null>(null);
  const nextLanguage = useCallback(() => pictureLanguage(askedLanguage.current?.ui === langRef.current ? askedLanguage.current.said : null, langRef.current), []);
  const mayRead = useCallback(() => {
    const s = statusRef.current;
    return s?.enabled === true && askRoute(s) === "local" && seesScreen(s.seeScreen, "local", localScreenRef.current);
  }, []);
  const previewAllowed = status?.enabled === true && status.seeScreen !== "off" && askRoute(status) === "local";
  useEffect(() => {
    const cancel = () => { cancelPreview(); idleRead.current.cancel(); };
    if (!previewAllowed) cancel();
    return cancel;
  }, [previewAllowed, cancelPreview]);
  const lastMarkWindow = useRef<ReturnType<OkFilowBridge["beginQuestion"]> | undefined>(undefined);
  const [inkStatus, setInkStatus] = useState<"usingMark" | "markOffScreen" | null>(null);
  const [asksSee, setAsksSee] = useState(true);
  /** The last answer's visuals in global DIP, for "Replay last answer". */
  const lastShown = useRef<{ avoid?: PlainRect[]; points: Parameters<OkFilowBridge["point"]>[0]; marks: Parameters<OkFilowBridge["draw"]>[0]; model: BuddyModel | null; cards: OkFilowCard[]; media?: MediaShow } | null>(null);
  const token = useRef<string | null>(null);
  const statusRef = useRef<OkFilowStatus | null>(null);
  statusRef.current = status;
  // Going outside: the first-send notice on screen, what is in flight right now, who would receive what.
  const [notice, setNotice] = useState<NoticeRequest | null>(null);
  const [outSnap, setOutSnap] = useState<OutboundSnapshot>({ active: false, kinds: [], names: [] });
  const [recipients, setRecipients] = useState<BuddyRecipients | null>(null);
  const [driverAsset, setDriverAsset] = useState<{available: boolean; installed: boolean; bytes: number; sha256: string} | null>(null);
  const [driverBusy, setDriverBusy] = useState(false);
  const [cuState, setCuState] = useState<{ active: boolean; intent: string }>({ active: false, intent: "" });
  const [cuConfirm, setCuConfirm] = useState<{ nonce: string; category: string; explanation: string; intent: string; action: string; targetExe: string; targetTitle: string } | null>(null);
  const outRef = useRef<OutboundController | null>(null);

  const warmup = useRef(createPanelWarmup());
  useEffect(() => {
    const b = okFilowBridge();
    setBridge(b);
    void b?.computerUse?.asset?.("status").then(setDriverAsset).catch(() => {});
    if (!b) return;
    void b.whenStarted?.().then(() => setAppStarted(true)).catch(() => {});
    void b.status().then(setStatus);
    void outRef.current?.recipients();
    history.current = loadHistory();
    setRecent(recentQuestions(history.current));
    void b.agents.list().then(setJobs).catch(() => {});
    void b.stt.status().then((s) => setSttReady(s.ready)).catch(() => setSttReady(false));
    // What the setup for this computer picked for looking at the screen (the switch shows it until the user chooses).
    void readLocalScreen();
    const offs = [
      b.onShortcutDown?.(() => warmup.current.interrupt()),
      b.onConfig(setStatus),
      b.onMode((m) => setModeState(m.mode)),
      b.outbound?.onChange(setOutSnap),
      b.computerUse?.onState((s) => setCuState({ active: s.active, intent: s.intent || "" })),
      b.computerUse?.onConfirm(setCuConfirm),
    ];
    b.outbound?.ready();
    return () => {
      offs.forEach((o) => o?.());
      // A panel that goes away can no longer be answered: nothing that was waiting may be sent.
      outRef.current?.dismissAll();
    };
  }, [readLocalScreen]);

  // Unknown at the first read (Ollama still starting): asked again once the app has started.
  useEffect(() => { if (appStarted && localScreen === null) void readLocalScreen(); }, [appStarted, localScreen, readLocalScreen]);

  // Can the chosen model answer at all? Read before the first question, when the source changes, and when the user
  // comes back to the panel (which closes when they click elsewhere) if the answer can have changed: a download ended, say.
  const [ready, setReady] = useState<Ready | null>(null);
  const answersFrom = askRoute(status);
  const offer = status?.enabled ? modelOffer(answersFrom, ready, status.offline) : null;
  const offeredRef = useRef(false);
  offeredRef.current = offer !== null;
  const lastReady = useRef<ReadFor & { ready: Ready | null } | null>(null);
  useEffect(() => {
    if (!appStarted || !status?.enabled) return;
    const stop = new AbortController();
    let busy = false;
    const read = async () => {
      if (busy) return;
      busy = true;
      try {
        // asked now: a take that starts or ends does not reach the status this page keeps
        const live = await okFilowBridge()?.status().catch(() => null);
        const now = { setup: getSetupPreference(), route: answersFrom };
        if (!live || stop.signal.aborted || !readAgain(lastReady.current, { ...now, offered: offeredRef.current, takeRunning: live.takeRunning })) return;
        let got: Ready | null = null;
        try {
          const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(30_000)]);
          const res = await fetch(`/api/buddy/ready?setup=${encodeURIComponent(now.setup)}`, { headers: await engineHeadersRef.current(), signal });
          if (res.ok) got = (await res.json()) as Ready;
        } catch { /* not known: nothing is said */ }
        if (stop.signal.aborted) return;
        lastReady.current = { ...now, ready: got };
        setReady(got);
      } finally { busy = false; }
    };
    void read();
    const again = () => void read();
    window.addEventListener("focus", again);
    return () => { stop.abort(); window.removeEventListener("focus", again); };
  }, [appStarted, status?.enabled, answersFrom]);

  useEffect(() => {
    if (!appStarted || !bridge || !status?.enabled || mode !== "idle" || localScreen === null || sttReady === null) return;
    return warmup.current.schedule(async (signal, claim) => {
      const s = await bridge.status().catch(() => null);
      if (!s || starting.current || stopping.current || audio.current || !s.enabled || s.takeRunning || s.mode !== "idle" || !claim()) return;
      if (idleForWarmup(s)) {
        try {
          const headers = await engineHeadersRef.current();
          if (signal.aborted) return;
          const warmStart = Date.now();
          const result = await fetch("/api/buddy/warm", {
            method: "POST", signal,
            headers: { "Content-Type": "application/json", ...headers },
            body: JSON.stringify({ setup: getSetupPreference(), language: langRef.current, sees: askSees(s.seeScreen),
              displayCount: s.displayCount, onBattery: s.onBattery }),
          });
          const outcome = result.ok ? await result.json() : null;
          const end = outcome?.ok ? "done" : outcome?.skipped ? "dismissed" : "error";
          bridge.timings?.({ run: "-", kind: "warm", end, marks: { warmStart, warmEnd: Date.now() } });
        } catch { /* A cancelled or unavailable warm-up leaves the question to load its model. */ }
      }
      if (sttReady) await warmQuestionVoice(bridge, signal).catch(() => {});
    });
  }, [appStarted, bridge, status?.enabled, status?.seeScreen, status?.provider, status?.offline, mode, localScreen, sttReady]);

  const setMode = useCallback((m: OkFilowMode, extra?: Record<string, unknown>) => {
    setModeState(m);
    void okFilowBridge()?.setMode(m, extra);
  }, []);

  const stopAudio = useCallback(() => {
    panelMic.current = false;
    const a = audio.current;
    audio.current = null;
    if (!a) return;
    perfSignal("okfMicOpenAt");
    a.node.disconnect();
    a.stream.getTracks().forEach((tr) => tr.stop());
    void a.ctx.close();
    okFilowBridge()?.level(0);
  }, []);

  /** `listen`: the failure is about the recording in progress (microphone, recognizer), so main stops waiting for its keys to go up. */
  const fail = useCallback((raw: string, listen = false, micDenied = false) => {
    // Electron wraps errors thrown in the main process: "Error invoking remote method 'x': Error: msg".
    // A stopped Ollama: said in the user's language, and the desktop shell starts it in the background.
    const stopped = OLLAMA_STOPPED_ANSWER.test(raw);
    const plain = raw.replace(/^Error invoking remote method '[^']*':\s*(Error:\s*)?/, "");
    // A provider that refused the account (lib/buddy/providerError.ts): plain words and the button to the
    // keys; never its JSON. The details go to the log file only.
    const failure = practiceFailure(plain);
    const reason = micDenied ? "mic" : failure?.kind ?? null;
    const freeCode = freellmCodeOf(plain);
    setRecovery(reason);
    if (reason) setProblem("");
    const refused = stopped || reason ? null : reportProblem.current(plain);
    // FreeLLMAPI's failures come tagged from the server: shown in the panel's language, with its download link when it is not running
    const message = freeCode && freeCode !== "failed" && !micDenied ? localizeFreeLlmError(plain, lang) : reason ? coreText(`practiceFailure.${reason}`, lang, { provider: failure?.provider ?? "" }) : stopped ? t("ollamaStopped") : refused ? problemText(refused, t, coreText("menu.editEnv", lang)) : plainError(localizeFreeLlmError(plain, lang));
    setFreeDown(freeCode === "not_running");
    setError(message);
    okFilowBridge()?.text(message);
    // A recording this failure closes (below) is over for main too; an error about anything else leaves the keys' hold alone.
    const ends = listen || Boolean(audio.current);
    setMode("error", { error: message, ...(stopped ? { code: "ollama_stopped" } : {}), ...(ends ? { listen: true } : {}) });
    // Hands-free dictation: nothing more is typed after an error; words still waiting for a pause are kept in the box below.
    const f = flow.current;
    flow.current = null;
    typingRun.current++;
    const rest = f ? joinTranscript(f.pending(), partial.current) : "";
    if (rest) setTyped((was) => joinTranscript([was, rest], ""));
    // A failure never leaves the mic open.
    if (audio.current) {
      stopAudio();
      void okFilowBridge()?.stt.stop().catch(() => {});
    }
  }, [lang, setMode, stopAudio, t]);

  const engineHeadersRef = useRef<() => Promise<Record<string, string>>>(async () => ({}));
  const engineHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const b = okFilowBridge();
    if (!b?.accessPassword) return {};
    if (!token.current) {
      const res = await fetch(`${b.sessionUrl}/api/session`, { method: "POST", headers: { "X-Access-Password": b.accessPassword } });
      if (res.ok) token.current = ((await res.json()) as { engineToken?: string }).engineToken ?? null;
    }
    return token.current ? { Authorization: `Bearer ${token.current}` } : {};
  }, []);
  engineHeadersRef.current = engineHeaders;

  // Nothing carrying the user's content leaves this window except through this controller: it asks
  // before the first send to each recipient, adds the header the server checks, and drives the signal.
  if (!outRef.current) {
    outRef.current = createOutboundController({
      consent: () => statusRef.current?.consent,
      save: async (_next, also, changes) => {
        const b = okFilowBridge();
        if (!b) return false;
        // Only this window's changes: main merges them into what is stored now.
        const s = await b.configure({ consentChanges: changes, ...also });
        statusRef.current = s;
        setStatus(s);
        // A yes that main did not store is not a yes.
        return changesStored(s.consent ?? {}, changes);
      },
      fetchRecipients: async () => {
        const res = await fetch("/api/buddy/recipients", { headers: await engineHeadersRef.current() });
        const got = res.ok ? ((await res.json()) as BuddyRecipients) : null;
        if (got) setRecipients(got);
        return got;
      },
      signal: {
        begin: (id, kind, names) => okFilowBridge()?.outbound?.begin(id, kind, names),
        end: (id, o) => okFilowBridge()?.outbound?.end(id, o),
      },
      onNotice: (head) => {
        setNotice(head);
        if (head) okFilowBridge()?.notice?.open();
        else okFilowBridge()?.notice?.close();
      },
    });
  }
  const out = outRef.current;

  /**
   * The cloud voice, behind the notice and the signal. A Blob: play it. "system": the user kept the
   * voice on this PC. null: the notice was closed without a choice, say nothing.
   */
  const cloudVoice = useMemo(() => cloudVoiceAudio({ out, headers: engineHeaders, onKept: () => setNote(t("kept_voice")), unknown: () => t("noticeUnknown") }), [engineHeaders, out, t]);
  const cloudVoiceRef = useRef(cloudVoice);
  cloudVoiceRef.current = cloudVoice;

  // The three voices (natural on this PC, this PC's own, cloud) live in lib/buddy/voice.ts; the cloud
  // one gets its audio only through cloudVoice above, so the notice and the signal always come first.
  const langRef = useRef(lang);
  langRef.current = lang;
  const tRef = useRef(t);
  tRef.current = t;
  /** How many sentences of the text in the bubble come before the ones the voice is saying (0, or more after a Resume). */
  const spokenBase = useRef(0);
  const speaker = useMemo(() => createSpeaker({
    bridge: okFilowBridge,
    status: () => statusRef.current,
    isCurrent: (id) => run.current === id,
    uiLang: () => langRef.current,
    labels: () => (answerCtx.current?.gate?.list ?? answerCtx.current?.marks ?? []).map(mark => mark.label),
    cloudAudio: (text) => cloudVoiceRef.current(text),
    // A refused key or a used-up quota: said once in plain words, and this PC's voices read from then on.
    onCloudError: (error) => reportProblem.current(error) !== null,
    onFallback: (reason) => setNote(tRef.current(`voiceWhy_${reason}`)),
    onVoiceSkipped: (id, reason) => markVoiceSkipped(timing.current, id, reason),
    onNoVoice: (language) => {
      const notice = missingVoiceNotice(langRef.current, language);
      setNote(notice);
      const ctx = answerCtx.current;
      if (ctx?.id === run.current) ctx.voiceNotice = notice;
    },
    // The bubble next to the pointer keeps the sentence being spoken in view.
    // The marks of that sentence start drawing now (HeyClicky: a line's drawing starts with its audio).
    onSentence: (index) => reportSpokenSentence(answerCtx.current, spokenBase.current + index,
      n => okFilowBridge()?.spoken?.(n), releaseRef.current),
    // The speed baseline: the first audible sample of the answer (once per run), and the voice's first piece.
    onAudible: (id, at) => {
      const tm = timing.current;
      if (!tm || tm.run !== id) return;
      if (tm.ended === "stopped") { tm.marks.afterStop = (tm.marks.afterStop ?? 0) + 1; return; }
      if (tm.ended || tm.marks.voice !== undefined) return;
      tm.marks.voice = at;
      perfSignal("okfVoiceAt", at);
    },
    onSynth: (id, at) => { if (timing.current?.run === id) markTime(timing.current, "synth", at); },
  }), []);
  // lang: the answer's language from the server (X-Buddy-Lang); without it the voice detects it from the text.
  // base: how many sentences of the text in the bubble come before what is spoken now (a Resume says only the rest).
  const speak = useCallback((text: string, id: number, lang?: string, base = 0) => {
    spokenBase.current = base;
    return speaker.speak(text, id, { lang });
  }, [speaker]);
  useEffect(() => speaker.attach(), [speaker]);

  // Hands-free: after each answer the mic opens again until it is switched off.
  const listenAgain = useRef<() => void>(() => {});
  // A paired phone's question waiting for the presenter's yes (lib/buddy/phoneAsk.ts): `yesFor` is the
  // recipient the notice names ("local": it stays on this PC), `who` that recipient in words.
  // `key` names it in the desktop app's inbox; `label` is the device, how it is connected and its short code.
  const [phoneNotice, setPhoneNotice] = useState<{ key: string; question: string; device: string; label: string; yesFor: string; who: string | null; assistant: boolean } | null>(null);
  /** The assistant's question being answered now: its key in the desktop app's inbox. */
  const assistantKey = useRef<string | null>(null);
  /** A question out of the inbox whose notice is not up yet; null again when it is taken back meanwhile. */
  const phoneOpening = useRef<string | null>(null);
  const phoneNoticeRef = useRef(phoneNotice);
  phoneNoticeRef.current = phoneNotice;
  // How many phone questions wait in the desktop app's inbox: a count on a badge, their text only when the presenter opens it.
  const [phoneWaiting, setPhoneWaiting] = useState(0);
  const noticeRef = useRef(notice);
  noticeRef.current = notice;
  const phoneBox = useRef<HTMLDivElement>(null);
  useEffect(() => { if (phoneNotice) phoneBox.current?.focus(); }, [phoneNotice]);

  /**
   * Second, narrow request: just the point for what the answer described. Null when there is none.
   * `to` is who the question itself went to (null: it stayed on this PC, and so does this one).
   */
  const groundAnswer = useCallback(async (question: string, answer: string, expectsPoint: boolean, images: string[], shot: OkFilowCapture, signal: AbortSignal, to: Recipient | null, id: number) => {
    const element = answerTarget(question, answer, shot.elements ?? []);
    const display = element && shot.displays.find((d) => d.index === element.screen);
    if (element && display) {
      const p = { x: (element.x1 + element.x2) / 2, y: (element.y1 + element.y2) / 2, label: element.name, screen: element.screen };
      return { ...pointToDisplay(p, display.bounds), label: element.name };
    }
    if (!expectsPoint) return undefined;
    const send = async (consent: Record<string, string>) => {
      const res = await fetch("/api/buddy/ask", {
        method: "POST",
        signal,
        // the speed baseline: the server measures this grounding request apart from the answer (lib/buddy/timing.ts)
        headers: { "Content-Type": "application/json", ...(await engineHeaders()), ...consent, "X-Filow-Run": `${id}g` },
        body: JSON.stringify({
          question: `${question}\nYou answered: "${answer.slice(0, 300)}". Reply with only the tag [POINT:x,y:label:screenN] for that thing, on the 0-1000 grid, and nothing else. If it is not visible, reply NONE.`,
          images,
          screens: shot.screens,
          elements: shot.elements,
          history: [],
          requestLanguage: requestLanguage(question, langRef.current), uiLanguage: langRef.current,
          // the same door as the answer: never another cloud than the one the user said yes to
          provider: to ? (to.id === FREELLM_ID ? "freellm" : "cloud") : "local",
          setup: getSetupPreference(),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      return res.text();
    };
    // Consent can be withdrawn between the answer and this second send.
    if (to && out.standing("ask", to) !== "granted") return undefined;
    const raw = to ? await out.sending("ask", to, send) : await send({});
    const error = raw.split("\n[ERROR] ")[1];
    if (error) throw new Error(error.trim());
    const p = parseBuddyAnswer(raw, shot.screens, shot.screens.find((x) => x.cursor)?.index ?? 1).points[0];
    const d = p && shot.displays.find((x) => x.index === p.screen);
    return p && d ? { ...pointToDisplay(p, d.bounds), label: p.label } : null;
  }, [engineHeaders, out]);

  /**
   * Ends the answer in progress for good: the request to the model (the server stops the model when
   * the request goes), the voice, the notice still waiting. What was already said goes into the
   * conversation. Returns what was on screen, or null when no answer was being fetched.
   */
  const endAnswer = useCallback(() => {
    run.current++;
    const was = turn.current.stop(history.current);
    asking.current?.abort();
    // A paused answer that ends is no longer paused.
    pausedRef.current = false;
    setPaused(false);
    drawClock.current.resume(performance.now());
    speaker.stop();
    window.speechSynthesis?.cancel();
    if (was && was.history !== history.current) {
      history.current = was.history;
      saveHistory(history.current);
      setRecent(recentQuestions(history.current));
    }
    return was;
  }, [speaker]);

  /**
   * Stop (the button, Escape): the answer ends at once and what was already said stays, marked as
   * stopped. Not an error. Hands-free goes back to listening, as after any answer.
   */
  const stopAnswer = useCallback(() => {
    const b = okFilowBridge();
    if (!b || (modeRef.current !== "thinking" && modeRef.current !== "speaking")) return false;
    const tm = timing.current;
    markTime(tm, "stopHeard");
    const ctx = answerCtx.current;
    // How many marks had begun to draw (the rest wait for a Resume), on the clock that stood still during a pause.
    const begun = ctx ? marksBegun(ctx.starts, drawClock.current.at(performance.now())) : 0;
    // The marks the voice had not reached yet are drawn on Resume with the rest.
    const allMarks = ctx?.gate && ctx.gate.list.length > ctx.marks.length ? ctx.gate.list : ctx?.marks ?? [];
    const was = endAnswer();
    // Nothing of the stopped answer may still go out, and the pointer stops flying to places.
    outRef.current?.dismissAll();
    b.point([]);
    setStopped(true);
    if (was) { setAnswer(was.shown); b.text(was.shown); }
    // What Resume would do (lib/buddy/turn.ts): the model carries on, the question is asked again,
    // or (the whole answer was there) the voice says the sentences it has not said and the pen draws the marks not begun.
    const offer = turn.current.offer();
    // The speech queue knows the chunks not started yet; the voice knows how far into its chunk it got.
    const where = ctx?.speaking && ctx.voice ? ctx.voice.where(speaker.left()) : { heard: 0, left: ctx?.speaking ? speaker.left() : "" };
    const left = offer?.kind === "speak" ? where.left : "";
    resumeInfo.current = offer && ctx ? { typed: ctx.typed, lang: ctx.lang, left, heard: where.heard, marks: allMarks, from: begun, avoid: ctx.gate?.avoid ?? ctx.avoid } : null;
    // Nothing left to say or draw, or an answer that was not a question to the model: no Resume.
    if (!resumeInfo.current || (offer?.kind === "speak" && !left && begun >= allMarks.length)) turn.current.discard();
    setResumable(turn.current.offer() !== null);
    // The pill is told before the mode, so the stopped pill comes up with its Resume.
    b.pill?.({ sees: seesScreen(statusRef.current?.seeScreen, askRoute(statusRef.current), localScreenRef.current), paused: false, resumable: turn.current.offer() !== null });
    setMode("idle", { stopped: true, holdMs: 4000 });
    // The speed baseline: silent now; what still reaches the screen or the speaker for this run is counted for 2 s, then sent.
    if (tm && !tm.ended) {
      markTime(tm, "silent");
      tm.marks.afterStop = 0;
      tm.ended = "stopped";
      setTimeout(() => { tm.ended = null; sendTimings(tm, "stopped", b); }, 2000);
    }
    // Hands-free listens again, after a moment: listening clears the bubble, and what was stopped should be seen first.
    if (handsFree.current) setTimeout(() => { if (handsFree.current && modeRef.current === "idle") listenAgain.current(); }, 2500);
    return true;
  }, [endAnswer, setMode, speaker]);

  /** Pause (the button, the key): the text, the voice, the pointer and the pen hold still. False when no answer is in progress. */
  const pauseAnswer = useCallback(() => {
    if ((modeRef.current !== "thinking" && modeRef.current !== "speaking") || pausedRef.current) return false;
    pausedRef.current = true;
    setPaused(true);
    // The request goes on being read into a buffer (nothing upstream times out); it is shown on Resume.
    turn.current.pause();
    speaker.pause();
    drawClock.current.pause(performance.now());
    return true;
  }, [speaker]);

  /**
   * `resume`: this question carries on a stopped answer whose first part (`shown`) is on screen and
   * is the conversation's last answer (Resume after Stop, lib/buddy/turn.ts resumePlan); `said`: the
   * start of it the user already heard, which the voice does not say again.
   */
  const ask = useCallback(async (question: string, opts: { preview?: SpokenPicture | null; speaking?: SpokenPicture | null; typed?: boolean; retry?: boolean; resume?: { shown: string; said?: string }; phone?: { device: string; yesFor: string; assistant?: boolean; answered?: (text: string) => void } } = {}) => {
    if (lessonTurn.current) return;
    setRecovery(null);
    const b = okFilowBridge();
    if (!b) return;
    // A paired phone's question (lib/buddy/phoneAsk.ts): asked only after the presenter's yes for this one
    // question (`yesFor`: the recipient that yes named), and never over an answer, a recording or a notice.
    const source: AskSource = opts.phone ? "phone" : "presenter";
    const plan = askPlan(source, { typed: opts.typed, typedVoice: statusRef.current?.typedVoice });
    if (opts.phone && (modeRef.current !== "idle" || opts.resume)) return;
    pictures.current.asked(opts.preview, opts.speaking);
    const questionWindow = panelMarkWindow(plan.capture, Boolean(opts.resume || opts.retry), lastMarkWindow, b.beginQuestion);
    setInkStatus(null);
    // The presenter asks something: a phone's question still waiting for their yes is dropped, never asked after.
    if (!opts.phone && phoneNoticeRef.current) { b.phoneAskDone?.(phoneNoticeRef.current.key, "dropped"); setPhoneNotice(null); }
    // The speed baseline: a spoken question brings the marks taken while it was heard; a typed one starts here.
    const pending = opts.typed ? null : pendingMarks.current;
    pendingMarks.current = null;
    const tm: AnswerTiming = { run: "-", kind: pending ? "voice" : "typed", marks: { ...(pending ?? {}) }, ended: null };
    if (!pending) tm.marks.asked = Date.now();
    timing.current = tm;
    for (const name of ["okfRun", "okfFetchAt", "okfVoiceAt", "okfEnd"] as const) perfSignal(name);
    const resume = opts.resume;
    // A new question cuts the answer being spoken at once, before anything below is awaited
    // (the agent check alone took about half a second in the packaged app).
    endAnswer();
    // A new question: the stopped answer can no longer be carried on.
    turn.current.discard();
    setResumable(false);
    resumeInfo.current = null;
    answerCtx.current = null;
    setStopped(false);
    setAnswerNo((n) => n + 1);
    // "agent, ..." goes to a background job instead of the screen helper.
    // A new question drops any notice still waiting for the previous one: nothing of it may go out.
    out.dismissAll();
    // "whiteboard: ..." opens the whiteboard tutor with that topic (docs/whiteboard/SPEC.md).
    // (never from a phone: its words are a question, not a command)
    const boardTopic = resume || !plan.whiteboard ? "" : whiteboardTopic(question);
    if (boardTopic && b.showWhiteboard) {
      setHeard(question);
      b.showWhiteboard(boardTopic);
      sendTimings(tm, "whiteboard", b);
      return setMode("idle");
    }
    try {
      // The presenter's last answer, never a phone's: what a phone was told is not an agent's context.
      const lastAnswer = lastPresenterAnswer(history.current);
      // (a continuation is never an agent request: the answer it carries on came from the model; nor is a phone's question)
      let job = resume || !plan.agents ? null : await b.agents.start(question, lastAnswer);
      markTime(tm, "agentChecked");
      if (job) opts.speaking?.restore?.(); // no picture follows soon: a notice or a spoken reply comes first
      if (job && "needsConsent" in job) {
        // The task and the last answer would go to the maker of the coding agent: ask first.
        const { recipient, cli } = job.needsConsent;
        setHeard(question);
        b.text(t("noticeWaiting"));
        const decision = await out.allow("agent", recipient, cli);
        b.text("");
        if (decision === "dismissed") { sendTimings(tm, "dismissed", b); return setMode("idle"); }
        if (decision === "declined") {
          sendTimings(tm, "agent", b);
          setAnswer(t("kept_agent"));
          b.text(t("kept_agent"));
          return setMode("idle");
        }
        job = await b.agents.start(question, lastAnswer);
        if (job && "needsConsent" in job) { sendTimings(tm, "error", b); return fail(t("noticeUnknown")); }
      }
      if (job) {
        sendTimings(tm, "agent", b);
        const said = "offline" in job ? t("agentOffline") : t("agentStarted").replace("{title}", job.title);
        setHeard(question);
        setAnswer(said);
        b.text(said);
        setMode("speaking");
        const id = ++run.current;
        const spoke = !opts.typed || statusRef.current?.typedVoice;
        if (spoke) await speak(said, id);
        if (run.current === id) setMode("idle");
        if (handsFree.current) { if (spoke) reopenAfterSpeech(() => listenAgain.current(), () => handsFree.current && modeRef.current === "idle" && run.current === id); else listenAgain.current(); }
        return;
      }
    } catch (e) {
      sendTimings(tm, "error", b);
      return fail(e instanceof Error ? e.message : String(e));
    }
    const id = ++run.current;
    tm.run = id;
    perfSignal("okfRun", id);
    asking.current?.abort();
    const abort = new AbortController();
    asking.current = abort;
    // A drawing request is answered in one piece: a stop of it offers no Resume.
    turn.current.begin(id, question, abort, { resumable: plan.resumable && wantsDrawing(question) === null, continues: resume?.shown, ...(opts.phone ? { tag: { source: "phone" as const, device: opts.phone.device } } : {}) });
    let answerLang: string | undefined;
    // The one speech queue of this answer: sentence by sentence while the text arrives, each chunk at its
    // place among the bubble's sentences (the pill keeps that one in view), none started during a pause.
    // A phone's question is never read aloud, whatever "Read typed answers aloud" says (askPlan).
    const voiced = plan.voiced;
    const voice = createProgressiveSpeech({
      isCurrent: () => run.current === id && !abort.signal.aborted,
      unpaused: () => turn.current.unpaused(id),
      said: resume?.said,
      sentenceOnly: voiceRoute(statusRef.current) === "cloud",
      onFirstPiece: (text, cut) => {
        if (!voiced || tm.ended) return;
        markTime(tm, "firstPiece");
        tm.firstPiece = { length: text.length, cut };
      },
      speak: async (sentence, base) => {
        markSentence(tm, voiced, Boolean(opts.phone));
        if (!voiced) return;
        setMode("speaking");
        await speak(sentence, id, answerLang, base);
      },
    });
    answerCtx.current = { id, typed: opts.typed === true, speaking: voiced, marks: [], starts: [], voice };
    // "Look at my screen" (lib/buddy/sees.ts): off, the question goes with the user's words only.
    // A continuation follows the eye as it is now, not as it was when the question was first asked.
    // A phone's question goes with its words only: no screenshot is taken at all (askPlan).
    const screenQuestion = plan.capture && asksAboutScreen(question);
    // Still unknown (Ollama was starting at the first read): asked again; a known mode is cached.
    const local = screenQuestion || localScreenRef.current === null ? await readLocalScreen() : localScreenRef.current;
    if (abort.signal.aborted || run.current !== id) return;
    const screenAction = screenQuestion ? screenQuestionAction(askRoute(statusRef.current), local,
      statusRef.current?.seeScreen, sessionStorage.getItem("screenRouteAsked") === "1", !!resume) : "answer";
    let answerWithoutScreen = screenAction === "explain";
    if (screenAction === "offer") {
      setFreeScreenReady(false);
      sessionStorage.setItem("screenRouteAsked", "1");
      void (async () => {
        const res = await fetch("/api/freellm/check", { method: "POST", headers: await engineHeadersRef.current(), signal: abort.signal });
        const check = res.ok && await res.json();
        if (!abort.signal.aborted && run.current === id) setFreeScreenReady(check.ok === true && check.ready > 0);
      })().catch(() => {});
      opts.speaking?.restore?.(); // the choice may take long
      setHeard(question);
      setAnswer("");
      setError("");
      setMode("idle");
      b.text(coreText("screenRoute.needed", langRef.current));
      const route = await new Promise<ScreenRoute | null>((resolve) => {
        const cancel = () => resolve(null);
        abort.signal.addEventListener("abort", cancel, { once: true });
        setChooseScreenRoute(() => (choice: ScreenRoute | null) => {
          abort.signal.removeEventListener("abort", cancel);
          resolve(choice);
        });
        b.notice?.open();
      });
      setChooseScreenRoute(null);
      b.notice?.close();
      if (abort.signal.aborted || run.current !== id) return;
      if (!route) {
        answerWithoutScreen = true;
      } else {
        try {
          const updated = await b.configure({ provider: route, seeScreen: "on" });
          if (abort.signal.aborted || run.current !== id) return;
          statusRef.current = updated;
          setStatus(updated);
        } catch {
          turn.current.end(id);
          return fail(coreText("ui.saveError", langRef.current));
        }
      }
    }
    setNote(answerWithoutScreen ? coreText("screenRoute.off", langRef.current) : "");
    const seeing = !answerWithoutScreen && plan.capture && seesScreen(statusRef.current?.seeScreen, askRoute(statusRef.current), local);
    setAsksSee(seeing);
    setHeard(opts.phone ? t(opts.phone.assistant ? "assistantHeard" : "phoneHeard").replace("{device}", opts.phone.device).replace("{q}", question) : question);
    setAnswer(resume?.shown ?? "");
    setError("");
    setMode("thinking", { sees: seeing });
    b.text(resume?.shown ?? "");
    b.clearVisuals();
    try {
      // With "Look at my screen" off no picture of the screen is even taken.
      const shot: OkFilowCapture = plan.capture ? await b.capture({ images: seeing, questionWindow: await questionWindow }) : NO_CAPTURE;
      const early = opts.preview;
      if (early) settlePicture(early, seeing ? shot : undefined);
      markTime(tm, "captured");
      if (run.current !== id) return sendTimings(tm, "superseded", b);
      setInkStatus(panelInkStatus(shot));
      let anchor = shot.inkAnchor;
      // What the user circled goes in two ways: burnt into the screenshot, and as grid boxes in words.
      const marked = shot.marked ?? [];
      const images = !seeing ? [] : marked.length
        ? await Promise.all(shot.images.map((img, i) => burnStrokes(img, marked.filter((m) => m.screen === i + 1), statusRef.current?.color ?? "#ffb600")))
        : shot.images;
      const markedNote = plan.capture ? [describeMarked(marked), shot.selected ? `(Text I have selected: "${shot.selected}")` : ""].filter(Boolean).join("\n") : "";
      // Local or cloud is decided in one place (askRoute). The screenshot above was taken before the
      // notice so it shows the screen as it was when the user asked; nothing is sent until they say yes.
      // A plain photo request is answered by the card alone, on this PC, whatever "Answers from" says:
      // no notice for the cloud opens, because nothing of the question goes there.
      const photo = plan.capture && !shot.userInk && photoOnly(question, { drawing: wantsDrawing(question) !== null, resume: !!resume });
      let route = photo ? "local" : askRoute(statusRef.current);
      let to: Recipient | null = null;
      // "Local" can mean the user's own server (Settings > Advanced, model per task): that leaves this
      // PC too, so it gets the same notice and signal, naming "your server <name>".
      const viaServer = !photo && route === "local" ? (await out.recipients())?.server ?? null : null;
      markTime(tm, "recipients");
      if (run.current !== id) return sendTimings(tm, "superseded", b);
      // A phone's question: the route must be the one the presenter's yes named (it may have changed since).
      if (opts.phone && route === "local" && !viaServer && opts.phone.yesFor !== "local") throw new Error(t("noticeUnknown"));
      const leaves = leavesThisPc(route, viaServer);
      // No picture when a password field could not be shown to be blacked out: the shell held it (shot.held),
      // or it would leave this PC while the shell could not tell (shot.holdIfLeaves).
      const pictureHeld = Boolean(shot.held) || (leaves && Boolean(shot.holdIfLeaves));
      if (leaves) {
        const rec = await out.recipients();
        // Stopped while this was looked up: no notice opens for an answer nobody waits for.
        if (run.current !== id) return sendTimings(tm, "superseded", b);
        // A drawing, a 3D model or an illustration goes online to its own model: the notice names that maker (lib/buddy/drawModels.ts).
        const named = rec && askRouteRecipient(route, rec, opts.phone || resume || shot.userInk ? null : drawTaskFor(question));
        const recipient = named && localServer(named, t("outServer"));
        if (!recipient) throw new Error(t("noticeUnknown"));
        // A phone's question: the presenter's yes for this one question, given to a notice that named this
        // recipient, is the only yes that counts; a stored one is never read. Anyone else now: nothing goes.
        if (opts.phone && opts.phone.yesFor !== recipient.id) throw new Error(t("noticeUnknown"));
        // A yes given while the notice said "no picture of your screen is sent" does not cover the
        // screen: with the switch on it is withdrawn, so the full notice comes before any screenshot goes.
        if (!opts.phone && screenYesMissing(seeing, out.standing("ask", recipient) === "granted", statusRef.current?.askWordsOnly, recipient.id)) await out.forget(consentKey("ask", recipient));
        const asked = !opts.phone && out.standing("ask", recipient) === "ask";
        if (asked) { opts.speaking?.restore?.(); b.text(t("noticeWaiting")); }
        const decision = opts.phone ? "granted" : await out.allow("ask", recipient, undefined, !seeing);
        if (run.current !== id) return sendTimings(tm, "superseded", b);
        // Which notice the yes was given to is kept, so it is never stretched to cover more later.
        if (asked && decision === "granted") {
          const s = await b.configure({ askWordsOnly: wordsOnlyAfterYes(statusRef.current?.askWordsOnly, recipient.id, seeing) });
          statusRef.current = s;
          setStatus(s);
        }
        b.text("");
        if (decision === "dismissed") { sendTimings(tm, "dismissed", b); return setMode("idle"); }
        if (decision === "declined") {
          route = "local";
          setNote(t("kept_ask"));
        } else to = recipient;
      }
      // "Remember things about me" (lib/buddy/memory.ts): off by default. The facts that fit this question
      // come from this PC; with a question that leaves this PC they go only after their own yes
      // ("your saved preferences"). A no keeps them here and the question goes without them.
      const remembers = statusRef.current?.memory === true && Boolean(b.memory) && !opts.phone && !resume && !photo;
      let remembered: string[] = [];
      let memoryYes = false;
      if (remembers) {
        memoryYes = !to;
        if (to) {
          const waits = out.standing("memory", to) === "ask";
          if (waits) b.text(t("noticeWaiting"));
          const decision = await out.allow("memory", to);
          if (waits) b.text("");
          if (run.current !== id) return sendTimings(tm, "superseded", b);
          memoryYes = decision === "granted";
          if (waits && decision === "declined") setNote(t("kept_memory"));
        }
        if (memoryYes) remembered = (await b.memory!.recall(question).catch(() => [])).map((f) => f.text);
      }
      // What the server says about the answer: whether the model saw a picture (X-Buddy-Sees) and the
      // language it answered in (X-Buddy-Lang), which the voice uses to pick a matching voice.
      let seesText = false;
      let lastPoints = "", lastMarks = "";
      // What Windows names on screen (lib/buddy/snap.ts), in the displays' pixels: the marks are fitted to
      // those things, and the labels and the pointer keep off the text and buttons among them.
      const rects = elementRects(shot.elements ?? [], shot.displays);
      const avoid = avoidRects(rects, shot.displays);
      /** The marks on the displays' pixels, each fitted to the thing it is about. */
      const placeMarks = (marks: ReturnType<typeof parseBuddyAnswer>["marks"]) => snapMarks(marks.flatMap((m) => {
        const d = shot.displays.find((x) => x.index === m.screen);
        return d ? [markToDisplay(m, d.bounds)] : [];
      }), rects, shot.displays);
      // Read aloud (and not a continuation, whose sentences the voice counts from elsewhere): each mark
      // waits for its sentence (lib/buddy/marks-sync.ts). Read silently: drawn as the text arrives.
      const paced = voiced && !resume;
      /** The marks of the answer so far: drawn now, or handed to the voice's pace. */
      const showMarks = (list: ReturnType<typeof placeMarks>, raw: string) => {
        const ctx = answerCtx.current?.id === id ? answerCtx.current : null;
        if (paced && ctx) {
          ctx.gate = { list, at: markSentences(raw, shot.screens, shot.screens.find((s) => s.cursor)?.index ?? 1), spoken: ctx.spoken ?? ctx.gate?.spoken ?? -1, avoid };
          releaseMarks();
        } else if (ctx) sendMarks(list, 0, avoid);
        else b.draw(list, 0, avoid);
      };
      /** The pointer and the pen follow the text as it arrives (never during a pause: the caller holds them). */
      const showVisuals = (parsed: ReturnType<typeof parseBuddyAnswer>, raw: string) => {
        if (anchor && plan.visuals) {
          if (!lastPoints && parsed.text) {
            b.point([{ ...anchor, label: t("pointTarget") }], avoid);
            noteVisual(id);
            lastPoints = "anchor";
          }
          return;
        }
        if (!plan.visuals) return; // a phone's question: words only (askPlan)
        const points = JSON.stringify(parsed.points), marks = JSON.stringify(parsed.marks);
        if (parsed.points.length && points !== lastPoints) {
          const placed = parsed.points.flatMap(p => {
            const d = shot.displays.find(x => x.index === p.screen);
            return d ? [{ ...pointToDisplay(p, d.bounds), label: p.label }] : [];
          });
          b.point(placed, avoid);
          if (placed.length) noteVisual(id);
          lastPoints = points;
        }
        if (parsed.marks.length && marks !== lastMarks) {
          const list = placeMarks(parsed.marks);
          showMarks(list, raw);
          if (list.length) noteVisual(id);
          lastMarks = marks;
        }
      };
      const parseVisualAnswer = (raw: string) => {
        const result = parseBuddyAnswer(raw, shot.screens, shot.screens.find(s => s.cursor)?.index ?? 1, question);
        if (anchor) return wordsOnly(result);
        if (result.points.length === 1) result.points[0] = pointFromAnswer(result.points[0], result.text, shot.elements ?? []);
        return result;
      };
      const send = async (consent: Record<string, string>, quiet?: () => void) => {
        // X-Filow-Run: the speed baseline's server marks of this answer (lib/buddy/timing.ts); a number, nothing else.
        // The saved preferences' own yes travels in its own header (the server checks both).
        const memoryHeader: Record<string, string> = remembered.length && to ? { [MEMORY_CONSENT_HEADER]: consentKey("memory", to) } : {};
        const headers = { "Content-Type": "application/json", ...(await engineHeaders()), ...consent, ...memoryHeader, "X-Filow-Run": String(id) };
        // The small checks before the answer get the processor first; the answer runs low for this long at most.
        setTimeout(() => opts.speaking?.restore?.(), SENT_MS);
        // The eye was closed after the screenshot was taken (while the notice was open, say): the
        // picture is dropped here, at the last moment before anything is sent, and the question goes
        // with the words only. Nothing of the screen leaves.
        if (source === "presenter") askedLanguage.current = { ui: langRef.current, said: requestLanguage(question, langRef.current) };
        if (leaves && shot.holdIfLeaves && seeing) b.pictureHeld?.(shot.holdIfLeaves);
        const withScreen = !pictureHeld && stillSees(seeing, statusRef.current?.seeScreen);
        if (seeing && !withScreen) { setAsksSee(false); setInkStatus(null); anchor = undefined; }
        markTime(tm, "fetchStart");
        if (tm.marks.fetchStart !== undefined) perfSignal("okfFetchAt", tm.marks.fetchStart);
        const res = await fetch("/api/buddy/ask", {
          method: "POST",
          signal: abort.signal,
          headers,
          // sees: false when this question goes without the screen; else the user's own choice, or nothing so the setup decides
          // resume: the conversation ends with the part of the answer already shown, and the model carries on from it
          body: JSON.stringify({ ...panelQuestion(source, question, markedNote, langRef.current), images: withScreen ? images : [], ...(withScreen && shot.userInk ? { userInk: true } : {}), screens: shot.screens, elements: withScreen ? shot.elements : undefined, history: plan.history ? presenterHistory(history.current) : [], provider: route, setup: getSetupPreference(), sees: withScreen ? askSees(statusRef.current?.seeScreen) : false, ...(resume ? { resume: true } : {}), ...(remembered.length ? { memory: remembered } : {}) }),
        });
        if (!res.ok || !res.body) {
          // Refused before anything was forwarded (no yes on record, Offline mode, FreeLLMAPI without a key): nothing went outside.
          if (res.status === 403 || res.status === 409) quiet?.();
          throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error || `HTTP ${res.status}`);
        }
        seesText = res.headers.get("X-Buddy-Sees") === "text";
        if (seesText && anchor) { anchor = undefined; setInkStatus(null); }
        answerLang = res.headers.get("X-Buddy-Lang") ?? undefined;
        // The server answered from this PC after all (offline switch): nothing went outside.
        if (res.headers.get("X-Buddy-Provider") === "local") quiet?.();
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let got = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return got + decoder.decode();
          if (value && value.length) markTime(tm, "firstToken");
          got += decoder.decode(value, { stream: true });
          if (run.current !== id) return null;
          const partial = got.split("\n[ERROR]")[0];
          const parsedNow = parseVisualAnswer(partial);
          if (parsedNow.appWordsLanguage) answerLang = parsedNow.appWordsLanguage;
          const arrived = parsedNow.text;
          // A continuation is shown after the part already there, without the sentences the model says again.
          const shown = resume ? joinContinuation(resume.shown, arrived, { partial: true }) : arrived;
          // Paused: the text is kept, not shown (Resume shows it).
          if (!turn.current.progress(id, shown)) continue;
          setAnswer(shown);
          b.text(shown);
          if (shown) markTime(tm, "text");
          showVisuals(parsedNow, partial);
          voice.update(shown, false, moreFollows(partial, arrived));
        }
      };
      const raw = to ? (opts.phone ? await out.sendingOnce("ask", to, { recipientId: opts.phone.yesFor }, send) : await out.sending("ask", to, send)) : await send({});
      if (raw === null) return sendTimings(tm, "superseded", b);
      // Paused: what follows the text (the marks, the pointer, the voice, an error) waits for Resume.
      if (!(await turn.current.unpaused(id))) return sendTimings(tm, "superseded", b);
      const [answered, err] = raw.split("\n[ERROR] ");
      if (err) throw new Error(err.trim());
      const body = resume ? joinContinuation(resume.shown, answered.trim()) : answered;
      const parsed = parseVisualAnswer(answered);
      // A phone's question is answered in words only: no pointer, pen, cards, drawing or 3D model (askPlan).
      const { points, marks, cards, model, drawing, media, slide } = plan.visuals ? parsed : wordsOnly(parsed);
      // The user's own files and links named in the question go in the gallery first (never a phone's: plan.visuals).
      const gallery = [...(plan.visuals ? ownMedia(question) : []), ...media].slice(0, MAX_GALLERY);
      const text = resume ? joinContinuation(resume.shown, parsed.text) : parsed.text;
      // The raw stream retains app-word provenance; saved visuals identify who supplied the words.
      if (parsed.appWordsLanguage) answerLang = parsed.appWordsLanguage;
      void b.answerLog({ question, raw: body, visuals: { text, points, marks, cards, model, drawing, wordsSource: parsed.appWordsLanguage ? "app" : "model" }, images: shot.userInk ? [] : images, pictureIds: shot.userInk ? [] : shot.pictureIds ?? [], svg: drawing ? drawingSvg(drawing) : undefined }).catch(() => "");
      // A drawing or a model with no sentence is an answer too (it used to be thrown away as "empty").
      if (!text && !points.length && !marks.length && !cards.length && !model && !drawing && !gallery.length && !slide) throw new Error(t("emptyAnswer"));
      setAnswer(text);
      b.text(text);
      // A continuation: the conversation's last answer becomes the first part and what followed, with no second question.
      history.current = resume && history.current.at(-1)?.role === "assistant"
        ? [...history.current.slice(0, -1), { role: "assistant" as const, text: body.trim() }]
        : [...history.current, ...(opts.phone ? phoneTurns(question, opts.phone.device, body.trim()) : [{ role: "user" as const, text: question }, { role: "assistant" as const, text: body.trim() }])].slice(-12);
      saveHistory(history.current);
      setRecent(recentQuestions(history.current));
      opts.phone?.answered?.(text);
      // Learn after the answer, by the same route, only with the yes for it (memoryYes); never waits on it.
      let learning: Promise<unknown> | undefined;
      if (remembers && memoryYes) {
        learning = learnFacts({
          question, route, to,
          sending: (kind, recipient, send) => out.sending(kind, recipient, send),
          post: async (headers, payload) => fetch("/api/buddy/memory", { method: "POST", headers: { "Content-Type": "application/json", ...(await engineHeaders()), ...headers }, body: payload }),
          setup: getSetupPreference(),
          keep: (q, facts) => b.memory!.learn(q, facts),
        }).then((facts) => { if (facts.length) setLearned((n) => n + 1); });
      }
      if (answerCtx.current?.id === id) answerCtx.current.lang = answerLang;
      // From here a Stop keeps the conversation as it is: the whole answer is in it.
      turn.current.progress(id, text);
      turn.current.kept(id);
      const drawn = placeMarks(marks);
      const mapped = anchor && plan.visuals ? [{ ...anchor, label: t("pointTarget") }] : points.flatMap((p) => {
        const d = shot.displays.find((x) => x.index === p.screen);
        return d ? [{ ...pointToDisplay(p, d.bounds), label: p.label }] : [];
      });
      // A pen tag can be the model's only visual. Fly to the same object the pen describes.
      if (!mapped.length && marks.length) {
        const mark = drawn[0];
        const display = mark && shot.displays.find(d => d.index === mark.screen);
        if (mark && display) {
          const element = markTarget(mark, rects, display.bounds);
          const box = element ?? (mark.kind === "box" ? {
            left: Math.min(mark.x1, mark.x2), right: Math.max(mark.x1, mark.x2),
            top: Math.min(mark.y1, mark.y2), bottom: Math.max(mark.y1, mark.y2),
          } : null);
          const at = box ? { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }
            : mark.kind === "circle" ? { x: mark.x, y: mark.y }
            : mark.kind === "underline" ? { x: (mark.x1 + mark.x2) / 2, y: mark.y - 4 }
            : { x: mark.x2, y: mark.y2 };
          if (box) avoid.unshift(box);
          mapped.push({ ...at, label: mark.label || element?.name || t("pointTarget") });
        }
      }
      if (mapped.length && lastPoints !== "anchor" && JSON.stringify(points) !== lastPoints) { b.point(mapped, avoid); noteVisual(id); }
      // Drawn (or handed to the voice) already while the text arrived: the pen is not started again.
      if (drawn.length && JSON.stringify(marks) !== lastMarks) {
        showMarks(drawn, answered);
        noteVisual(id);
      }
      if (model) { b.showModel(model); noteVisual(id); }
      lastShown.current = { avoid, points: mapped, marks: drawn, model, cards: [] };
      if (drawing) {
        // The 2D drawing is shown as a card near the cursor; its image is our own SVG from validated shapes.
        const s = shot.screens.find((x) => x.cursor)?.index ?? 1;
        cards.unshift({ x: 500, y: 250, title: drawing.title, text: "", photo: "", svg: drawingSvg(drawing), screen: s });
      }
      if (cards.length) {
        // The cards show at once with their text. A picture means sending the card's subject to
        // Wikipedia, so it is looked up only after a yes, while the answer is spoken.
        const placed = cards.flatMap((c) => {
          const d = shot.displays.find((x) => x.index === c.screen);
          if (!d) return [];
          const at = pointToDisplay({ x: c.x, y: c.y, label: "", screen: c.screen }, d.bounds);
          return [{ lookup: c.photo, card: { ...at, title: c.title, text: c.text, photo: c.svg ? `data:image/svg+xml;base64,${btoa(c.svg)}` : "" } }];
        });
        const showCards = (list: Array<(typeof placed)[number]["card"]>) => {
          if (run.current !== id) return;
          if (lastShown.current) lastShown.current.cards = list;
          b.cards(list);
          if (list.length) noteVisual(id);
        };
        showCards(placed.map((p) => p.card));
        // (never for a phone's question: a picture is a send of its own, and a phone's yes covers one send only)
        if (placed.some((p) => p.lookup) && !statusRef.current?.offline && !opts.phone) {
          void (async () => {
            const rec = await out.recipients();
            if (!rec) return;
            const decision = await out.allow("photo", rec.photo);
            // Said every time, not only at the first no: a card without its picture needs its reason.
            if (decision === "declined" && run.current === id) setNote(t("kept_photo"));
            if (decision !== "granted" || run.current !== id) return;
            const withPhotos = await out.sending("photo", rec.photo, async (consent) => {
              const headers = { ...(await engineHeaders()), ...consent };
              return Promise.all(placed.map(async (p) => {
                if (!p.lookup) return p.card;
                const r = await fetch(`/api/buddy/photo?q=${encodeURIComponent(p.lookup)}`, { headers }).catch(() => null);
                return { ...p.card, photo: (r && r.ok ? ((await r.json()) as { dataUrl?: string | null }).dataUrl : null) ?? p.card.photo };
              }));
            });
            showCards(withPhotos);
          })().catch(() => {});
        }
      }
      if (gallery.length || slide) {
        // Pictures, animations and videos, and the slide (lib/buddy/media.ts): the slide's words show at
        // once; the pictures after one yes for the source the batch goes to, all looked up together.
        const where = shot.displays.find((d) => d.index === (shot.screens.find((x) => x.cursor)?.index ?? 1)) ?? shot.displays[0];
        const at = where ? { x: Math.round(where.bounds.x + where.bounds.width / 2), y: Math.round(where.bounds.y + where.bounds.height / 2) } : { x: 0, y: 0 };
        const showMedia = (g: MediaItem[], s: MediaShow["slide"]) => {
          if (run.current !== id) return;
          const value: MediaShow = { ...at, gallery: g, slide: s };
          if (lastShown.current) lastShown.current.media = value;
          b.media?.(value);
          noteVisual(id);
        };
        if (slide) showMedia([], { title: slide.title, points: slide.points, media: [] });
        void (async () => {
          const asks = [...gallery, ...(slide?.media ?? [])];
          const headers = await engineHeaders();
          const { items, declined } = await lookUpMedia(asks, {
            offline: Boolean(statusRef.current?.offline),
            allow: (r) => out.allow("photo", r),
            sending: (r, go) => out.sending("photo", r, (h) => go(h)),
            get: async (path, h) => { const r = await fetch(path, { headers: { ...headers, ...h } }); return r.ok ? r.json() : null; },
            ownLabel: t("mediaOwn"),
            lang: answerLang,
          });
          if (declined && run.current === id) setNote(t("kept_media"));
          const got = (list: Array<MediaItem | null>) => list.filter((x): x is MediaItem => x !== null);
          const g = got(items.slice(0, gallery.length));
          if (g.length || slide) showMedia(g, slide ? { title: slide.title, points: slide.points, media: got(items.slice(gallery.length)) } : null);
        })().catch(() => {});
      }
      // HeyClicky always shows you where. Small local models sometimes answer in words only: then ask
      // once more, narrowly, for the point, while the answer is already being spoken.
      // (not when the setup answered from text: the model saw no picture to point at)
      // (and not once the eye is closed: the grounding pass would send the screenshot again)
      const expectsPoint = asksWhere(question) || /\[POINT:[^\]]+\]/i.test(answered);
      const answerText = okfText(requestLanguage(question, langRef.current) ?? langRef.current);
      let bubbleText = text;
      let speakMissing = false;
      const grounding = plan.visuals && !mapped.length && !drawn.length && !cards.length && !model && !gallery.length && !slide && text && !seesText && !pictureHeld && stillSees(seeing, statusRef.current?.seeScreen)
        ? groundAnswer(question, text, expectsPoint, images, shot, abort.signal, to, id).then((p) => {
            if (run.current !== id || abort.signal.aborted) return;
            if (p) {
              b.point([p], avoid);
              if (lastShown.current) lastShown.current.points = [p];
              noteVisual(id);
            } else if (p === null) {
              bubbleText = text + "\n\n" + answerText("targetMissing");
              setAnswer(bubbleText);
              b.text(bubbleText);
              speakMissing = true;
            }
          }, (error: unknown) => {
            if (run.current !== id || abort.signal.aborted) return;
            const reason = plainError(error instanceof Error ? error.message : String(error));
            bubbleText = text + "\n\n" + answerText("positionError").replace("{reason}", reason);
            setAnswer(bubbleText);
            b.text(bubbleText);
          })
        : Promise.resolve();
      // The model is idle now, whatever the voice still says: it reads what the next question starts with.
      if (route === "local" && !viaServer && seeing && source === "presenter") {
        void idleRead.current.start([grounding, learning ?? Promise.resolve()], () => run.current === id && mayRead(), async signal => fetch("/api/buddy/history", {
          method: "POST", signal, redirect: "error", headers: { ...await engineHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify({ provider: "local", setup: getSetupPreference(), sees: askSees(statusRef.current?.seeScreen), language: nextLanguage(), history: presenterHistory(history.current), screens: shot.screens }),
        }));
      }
      setMode("speaking");
      // The sentences not said while the text arrived (the queue says each one once).
      await Promise.all([voice.finish(text), grounding]);
      if (run.current === id && answerCtx.current?.gate) {
        answerCtx.current.gate.spoken = Infinity;
        releaseMarks();
      }
      if (speakMissing && run.current === id && !abort.signal.aborted) await voice.finish(bubbleText);
      const ctx = answerCtx.current;
      if (run.current === id && ctx?.id === id && ctx.voiceNotice) {
        b.text(bubbleText + "\n\n" + ctx.voiceNotice);
      }
      turn.current.end(id);
      sendTimings(tm, run.current === id ? "done" : "superseded", b);
      if (run.current === id) setMode("idle");
      if (run.current === id && handsFree.current) { if (voiced) reopenAfterSpeech(() => listenAgain.current(), () => handsFree.current && modeRef.current === "idle" && run.current === id); else listenAgain.current(); }
    } catch (e) {
      voice.cancel();
      // A stop or a newer question: not an error, nothing is shown or logged as one.
      if (abort.signal.aborted || run.current !== id) return sendTimings(tm, "superseded", b);
      // A request that failed during a pause: the error is held and shown on Resume, never as a bubble during the pause.
      if (!(await turn.current.unpaused(id))) return sendTimings(tm, "superseded", b);
      turn.current.end(id);
      sendTimings(tm, "error", b);
      fail(e instanceof Error ? e.message : String(e));
      // Nothing of a failed answer goes on: a sentence being said is cut, the request is closed.
      speaker.stop();
      abort.abort();
      if (handsFree.current) setTimeout(() => handsFree.current && listenAgain.current(), 1500);
    }
  }, [endAnswer, engineHeaders, fail, groundAnswer, mayRead, nextLanguage, noteVisual, out, readLocalScreen, releaseMarks, sendMarks, setMode, speak, speaker, t]);

  /**
   * Resume (the button, the key). A paused answer carries on exactly where it paused: the text that
   * arrived meanwhile appears, the voice says its next sentence, the pen and the pointer move again.
   * A stopped answer is carried on (lib/buddy/turn.ts): the model continues from the last whole
   * sentence shown, or the same question is asked again when nothing was shown, or (the whole answer
   * was there) the voice says the sentences it has not said and the marks not begun are drawn, with
   * no request to the model. False when there is nothing to resume.
   */
  const resumeAnswer = useCallback(() => {
    const b = okFilowBridge();
    if (!b) return false;
    if (pausedRef.current) {
      pausedRef.current = false;
      setPaused(false);
      drawClock.current.resume(performance.now());
      const text = turn.current.resume();
      if (text) { setAnswer(text); b.text(text); }
      speaker.resume();
      return true;
    }
    const offer = turn.current.offer();
    const info = resumeInfo.current;
    if (!offer || !info || modeRef.current === "thinking" || modeRef.current === "speaking" || modeRef.current === "listening" || modeRef.current === "opening") return false;
    const plan = resumePlan(offer, history.current);
    if (plan.kind === "speak") {
      // The whole answer is there: say the rest, draw the rest. Stop and Pause work on it as on any answer.
      turn.current.discard();
      setResumable(false);
      setStopped(false);
      const id = ++run.current;
      turn.current.begin(id, plan.question);
      turn.current.progress(id, plan.shown);
      turn.current.kept(id);
      answerCtx.current = { id, typed: info.typed, lang: info.lang, speaking: Boolean(info.left), marks: [], starts: [] };
      setAnswer(plan.shown);
      b.text(plan.shown);
      // All of them, not only the ones still to draw: the marks went with the stopped answer's bubble,
      // so the ones drawn before the stop are shown again as they were (`from`), the rest are drawn now.
      if (info.marks.length) sendMarks(info.marks, info.from, info.avoid);
      setMode("speaking");
      void (async () => {
        if (info.left) await speak(info.left, id, info.lang, Math.max(0, splitSentences(plan.shown).length - splitSentences(info.left).length));
        turn.current.end(id);
        if (run.current === id) setMode("idle");
        if (run.current === id && handsFree.current) { if (info.left) reopenAfterSpeech(() => listenAgain.current(), () => handsFree.current && modeRef.current === "idle" && run.current === id); else listenAgain.current(); }
      })();
      return true;
    }
    if (plan.history !== history.current) {
      history.current = plan.history;
      saveHistory(history.current);
      setRecent(recentQuestions(history.current));
    }
    // A continuation's voice starts at the first sentence the user did not hear whole, not at the top.
    const said = sentenceParts(plan.shown).slice(0, info.heard).join("");
    void ask(plan.question, plan.kind === "continue" ? { typed: info.typed, resume: { shown: plan.shown, said } } : { typed: info.typed, retry: true });
    return true;
  }, [ask, sendMarks, setMode, speak, speaker]);

  /** The eye (its button on the pill, its shortcut): open or closed for the next question, stored as the user's own choice. */
  const toggleEye = useCallback(async () => {
    const b = okFilowBridge();
    const s = statusRef.current;
    if (!b || !s) return;
    const got = await b.configure({ seeScreen: eyeToggle(s.seeScreen, askRoute(s), localScreenRef.current) });
    statusRef.current = got;
    setStatus(got);
  }, []);

  /** A control of the pill, a shortcut, or the same button on this panel. */
  const control = useCallback((action: PillAction) => {
    if (action === "eye") void toggleEye();
    else if (action === "pause") pauseAnswer();
    else if (action === "resume") resumeAnswer();
    else stopAnswer();
  }, [pauseAnswer, resumeAnswer, stopAnswer, toggleEye]);

  const wakeCapture = useRef<ReturnType<typeof createWakeCapture> | null>(null);
  const wakeSilenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hadBubble = useRef<Promise<boolean> | undefined>(undefined);
  const startListening = useCallback(async (why: Purpose = "talk", carry?: Float32Array, held = false) => {
    warmup.current.interrupt();
    const b = okFilowBridge();
    if (!b) return;
    if (lessonTurn.current && (why !== "talk" || !panelMic.current || carry)) return;
    if (audio.current || starting.current || stopping.current) {
      // The last recording is still finishing (its words not typed yet): start right after it, so two
      // dictations close together neither merge nor lose words.
      if (stopping.current || pendingStop.current !== null) { queuedStart.current = why; queuedHold.current = held; }
      return;
    }
    hadBubble.current = why !== "dictate" ? b.bubbleOpen?.().catch(() => false) : undefined;
    wakeCapture.current?.stop();
    starting.current = true;
    pendingStop.current = null;
    session.current++;
    lessonCapture.current = lessonTurn.current ? { turn: lessonTurn.current, session: session.current, send: false } : null;
    purpose.current = why;
    // The speed baseline: a new question's marks start clean.
    if (why !== "dictate") pendingMarks.current = null;
    committed.current = [];
    partial.current = "";
    setNote("");
    flow.current = why === "dictate" && dictHandsFree.current ? createPhraseFlow() : null;
    vad.current = why === "handsfree" || flow.current ? createVad() : null;
    if (why !== "dictate") {
      // A new question interrupts the old answer (what it had said so far stays in the conversation);
      // dictation leaves the conversation alone.
      endAnswer();
      // A new question is being asked: the stopped answer can no longer be carried on.
      turn.current.discard();
      setResumable(false);
      setStopped(false);
      setHeard("");
      setAnswer("");
      setError("");
      b.text("");
      b.point([]);
    }
    // The microphone is asked for below and is not open yet: the pointer says "listening" (and a
    // dictation says "dictating" and plays its cue) only once it is, so nothing is said into a
    // microphone that is not there (lib/buddy/micOpen.ts; Windows once took 15 s to open one).
    setMode("opening", { purpose: why });
    // A dictation's last note goes at the press too; its own words come with the open microphone.
    if (why === "dictate") b.text("");
    const dict = why === "dictate" ? statusRef.current?.dictationStatus : undefined;
    micOpenMs.current = null;
    // Recognizer and microphone start together, and the sound is kept until the model is loaded, so the
    // first words are not lost while a model loads (it can take a second or two the first time).
    let recognizerReady = false;
    let queued: Float32Array[] = carry?.length ? [carry] : [];
    /** The microphone saved in Settings is not connected: the default one was opened instead. */
    let fallback = false;
    let noted = false;
    try {
      // "auto" here means the spoken language set in Settings (the shell resolves it); only when that is
      // automatic too does the recognizer detect what is spoken. The interface language is never used.
      // Dictation uses its own language setting ("auto" there means the speech language in Settings).
      const loading = b.stt.start(dict ? dict.language : "auto", why === "talk" && panelMic.current).then(
        (info) => {
          recognizerReady = true;
          for (const s of queued) b.stt.feed(s);
          queued = [];
          spoken.current = (info as { language?: string } | null)?.language ?? "";
          return null;
        },
        (e: unknown) => e ?? new Error("speech recognition did not start"),
      );
      const opening = openMicrophone<MediaStream>({
        open: async () => {
          // The microphone chosen in Settings, or the default one when that one was unplugged (never an error).
          const got = await openSelectedMic({ echoCancellation: true, noiseSuppression: true, channelCount: 1 }, () => { fallback = true; });
          // Test builds only (FILOW_OKF_QA_MIC_DELAY): the microphone is handed over this much later.
          const qaDelay = statusRef.current?.qaMicDelayMs ?? 0;
          if (qaDelay > 0) await new Promise((r) => setTimeout(r, qaDelay));
          return got;
        },
        // One that arrives after the wait was given up is closed at once: never open with nobody listening.
        close: (late) => late.getTracks().forEach((tr) => tr.stop()),
        onNote: () => { noted = true; b.text(t("micOpening")); },
        onOpened: (ms, used) => b.micOpened?.({ ms, state: used ? "live" : "late", fallback }),
      });
      const early = lessonTurn.current ? null : pictures.current.begin(why, held);
      // Only the held question key keeps the model out of the recognizer's way (its priority goes down).
      if (!early || !mayRead()) idleRead.current.cancel();
      else {
        const signal = early.abort.signal;
        const setup = getSetupPreference();
        const sees = askSees(statusRef.current?.seeScreen);
        const headers = engineHeadersRef.current();
        void startSpokenPicture(early, mayRead, async () => {
          const params = new URLSearchParams({ setup });
          if (sees !== undefined) params.set("sees", String(sees));
          const check = await fetch(`/api/buddy/picture?${params}`, { headers: await headers, signal, redirect: "error" });
          return check.ok && (await check.json()).eligible === true;
        }, () => b.capture({ images: true, preview: true }), async shot => {
          const response = await fetch("/api/buddy/picture", {
            method: "POST", signal, redirect: "error", headers: { ...await headers, "Content-Type": "application/json" },
            body: JSON.stringify({ provider: "local", setup, sees, language: nextLanguage(), history: presenterHistory(history.current),
              screens: shot.screens, images: shot.images, question: "This is the screen now." }),
          });
          if (!response.ok) throw new Error("picture unavailable");
        }, low => b.modelPriority?.(low));
      }
      micOpening.current = opening;
      const got = await opening.done;
      micOpening.current = null;
      if (got.state === "abandoned") {
        cancelPreview();
        // The keys went up, or the wait ended, with the microphone still not open: nothing was recorded,
        // and the user is told that (never to hold the keys longer). Escape just ends it.
        starting.current = false;
        pendingStop.current = null;
        flow.current = null;
        vad.current = null;
        void b.stt.stop().catch(() => {});
        const told = abandonedNote(got);
        // The shell logs a dictation that gave nothing and keeps it for "Report a problem" (an empty text is never typed).
        if (got.why !== "cancelled" && why === "dictate") void b.typeText("", "", false).catch(() => null);
        if (told) {
          b.micOpened?.({ ms: got.waitedMs, state: "waiting", fallback });
          const line = micNoteText(told, t);
          if (why === "dictate") setNote(line);
          else setError(line);
          b.text(line);
          // (`listen`: main stops waiting for these keys to go up)
          setMode("error", { error: line, listen: true });
        } else if (got.why === "released") {
          // A tap: the keys were up again before a microphone that was not slow had opened. Nothing was
          // recorded (the microphone that came was closed at once), and the usual hint is the true one.
          if (why === "dictate") {
            b.text(dictT("nothingHint", { keys: dict?.chordLabel ?? "" }));
            setMode("idle", { holdMs: 5000 });
          } else {
            b.text(t("notHeard"));
            setMode("error", { error: t("notHeard") });
          }
        } else {
          b.text("");
          setMode("idle");
        }
        // A press that came meanwhile (the user trying again) starts now.
        const next = queuedStart.current;
        queuedStart.current = null;
        if (next) void startRef.current(next, undefined, queuedHold.current);
        return;
      }
      const stream = got.stream;
      micOpenMs.current = got.openMs;
      const ctx = new AudioContext({ sampleRate: 16000 });
      const src = ctx.createMediaStreamSource(stream);
      const meter = createMicMeter();
      const node = floatMicNode(ctx, src, (samples, peak) => {
        const level = meter(centeredRms(samples), samples.length * 1000 / ctx.sampleRate);
        if (recognizerReady) b.stt.feed(samples);
        else if (queued.length < 512) queued.push(samples); // 51.2 s while a model loads
        b.level(level);
        micTick.current(Math.min(1, peak * 2.5), performance.now());
      }, () => {
        // The microphone is open: from here the pointer says so, and what is said is heard.
        setMode("listening", { purpose: why });
        if (why === "dictate") {
          const keys = dict?.chordLabel ?? "";
          b.text(flow.current ? dictT("dictatingHandsFree", { keys }) : dictT("dictating"));
          if (dict?.sound || dict?.screenReader) playCue(true);
        } else if (noted) b.text("");
        if (fallback) {
          // Said in the panel, and on the pointer until the first words come: the default microphone listens.
          setNote(t("micFallback"));
          b.text(t("micFallback"));
        }
        // The speed baseline: a question's marks start with the open microphone (dictation is not measured).
        if (why !== "dictate") {
          const at = Date.now();
          pendingMarks.current = { ...(pendingMarks.current ?? {}), micOpen: at };
          perfSignal("okfMicOpenAt", at);
        }
      });
      audio.current = { ctx, stream, node };
      await node.ready;
      const failed = await loading;
      if (failed) throw failed;
      starting.current = false;
      if (pendingStop.current !== null) {
        const send = pendingStop.current;
        pendingStop.current = null;
        void stopRef.current(send, true);
      }
    } catch (e) {
      cancelPreview();
      starting.current = false;
      pendingStop.current = null;
      micOpening.current = null;
      // A press queued behind this start must not swallow the next real release (the microphone would
      // stay open with nothing to stop it).
      queuedStart.current = null;
      stopAudio();
      void b.stt.stop().catch(() => {});
      // (a refusal can come without words: its name then says what it was)
      if (e instanceof Error && /^(NotAllowedError|PermissionDeniedError|SecurityError)$/.test(e.name)) {
        fail(e.message || e.name, true, true);
      } else {
        fail(e instanceof Error ? e.message || e.name : String(e), true);
      }
    }
  }, [cancelPreview, dictT, endAnswer, fail, mayRead, nextLanguage, setMode, stopAudio, t]);
  const startRef = useRef(startListening);
  startRef.current = startListening;

  const stopListening = useCallback(async (send: boolean, deferred = false) => {
    const b = okFilowBridge();
    if (!b) return;
    // A press that came while the last one was still finishing waits in queuedStart; its own release
    // (before it could start) just drops it. `deferred`: this is the stop that was waiting for the
    // microphone to open, not that press's release, so the recording is stopped and the press starts after.
    if (queuedStart.current && !deferred) { queuedStart.current = null; return; }
    if (send) pictures.current.released();
    else cancelPreview();
    if (starting.current) {
      pendingStop.current = send;
      // The microphone is still opening: a quick open is waited for (a short tap), a slow one is given
      // up on and said so; Escape ends the wait at once (lib/buddy/micOpen.ts).
      if (send) micOpening.current?.release();
      else micOpening.current?.cancel();
      // The microphone is open and only the recognizer is still loading: the keys are up, so the
      // microphone closes now. What was said until here is kept (`queued`) and heard once the recognizer
      // is ready; nothing said after the keys went up is recorded.
      stopAudio();
      return;
    }
    // (`deferred`: the stop that waited for the recognizer; its microphone was closed when the keys went up)
    const speaking = pictures.current.speaking;
    if (!audio.current && !deferred) {
      if (!stopping.current) speaking?.restore?.();
      return;
    }
    stopping.current = true;
    // Hands-free dictation: from here the rest is typed below, not phrase by phrase.
    const phrases = flow.current;
    flow.current = null;
    /**
     * A press that came while this recording was finishing starts now. Once per stop: by the time this
     * stop's words are in the app another recording may be stopping, and its flag is not ours to clear.
     */
    let handedOver = false;
    /** The answer puts the model's priority back, once its picture of the screen is taken. */
    let passedOn = false;
    const startQueued = () => {
      if (handedOver) return;
      handedOver = true;
      stopping.current = false;
      const next = queuedStart.current;
      queuedStart.current = null;
      if (next) void startRef.current(next, undefined, queuedHold.current);
    };
    try {
    const why = purpose.current;
    const sid = session.current;
    const draft = lessonCapture.current;
    /** This recording's microphone was slow to open: what to say if it gave no words. */
    const slowMic = emptyRecordingNote(micOpenMs.current);
    const finishCapture = async () => {
      stopAudio();
      try { await b.stt.stop(); } catch { /* the error already reached onResult */ }
    };
    const stopped = finishCapture();
    if (!send) setMode("idle");
    await stopped;
    if (why !== "dictate" && pendingMarks.current) pendingMarks.current.sttStop = Date.now();
    // The worker flushes before acknowledging stop. Allow one turn for final-result IPC.
    await waitForTranscript(() => Boolean(joinTranscript(committed.current, partial.current)), why === "dictate", () => Boolean(queuedStart.current));
    // A new recording started meanwhile (a press during hands-free): leave its state alone.
    if (session.current !== sid) return;
    const question = joinTranscript(committed.current, partial.current);
    if (draft) {
      if (send && draft.send && draft.session === sid && draft.turn === lessonTurn.current && question) {
        await b.lessonDraft?.(draft.turn, question);
      }
      b.text("");
      return setMode("idle");
    }
    const dict = statusRef.current?.dictationStatus;
    if (why === "dictate" && (dict?.sound || dict?.screenReader)) playCue(false);
    if (!send) { typingRun.current++; b.text(""); return setMode("idle"); }
    if (why === "dictate") {
      // The words of this dictation are complete. A press that came meanwhile starts recording now, not
      // after these words are in the app: putting them there waits for the user's keys to be up, and
      // they are down again, so the next dictation would lose its first seconds (or all of it).
      const spokenIn = spoken.current;
      startQueued();
      /** False once the next press took the panel over: its bubble and state are left alone. */
      const mine = () => session.current === sid;
      const say = (text: string) => { if (mine()) b.text(text); };
      const idle = (extra?: { holdMs?: number }) => { if (mine()) setMode("idle", extra); };
      // Phrases of a hands-free dictation still on their way into the app go first.
      await typing.current;
      // The bubble near the mouse says what happened when the user must act (copied) or nothing came.
      if (!question && phrases?.typed) { say(""); return idle(); }
      if (!question) {
        // Issue #7: a press too short to say anything used to end without a word about what to do.
        // The shell logs it and keeps it for "Report a problem" (an empty text is never typed).
        void b.typeText("", spokenIn, false).catch(() => null);
        // After a microphone that was slow to open the words were lost there: said so, not "hold the keys".
        if (slowMic) { say(micNoteText(slowMic, t)); return idle({ holdMs: 6000 }); }
        say(phrases ? dictT("nothing") : dictT("nothingHint", { keys: dict?.chordLabel ?? "" }));
        return idle({ holdMs: phrases ? 2500 : 5000 });
      }
      say("");
      const r = await b.typeText(question, spokenIn, Boolean(phrases)).catch(() => null);
      const paste = pasteKeys(dict?.platform ?? "win32");
      // Only filler sounds were heard: nothing to type, said like "nothing heard".
      if (r?.action === "none") { say(phrases?.typed ? "" : dictT("nothing")); return idle(phrases?.typed ? {} : { holdMs: 2500 }); }
      if (!r || !r.ok) { setNote(dictT("failed")); setTyped(question); say(dictT("failed")); return idle({ holdMs: 4500 }); }
      if (r.action === "refused") {
        // A password box: nothing was typed, copied or kept, and the words leave the panel too.
        if (mine()) setHeard("");
        setNote(dictT("refusedPassword"));
        say(dictT("refusedPassword"));
        return idle({ holdMs: 5000 });
      }
      if (r.action === "copy") {
        const line = dictT(copiedKey(r.reason), { paste });
        setNote(line);
        say(line);
        return idle({ holdMs: 5000 });
      }
      setNote(dictT("typed"));
      return idle();
    }
    if (!question) {
      cancelPreview();
      if (why === "handsfree" && handsFree.current) { setMode("idle"); return listenAgain.current(); }
      // The keys are down again (a press waits in queuedStart and starts in `finally`): this recording's
      // "I didn't catch that" is not said over the new one.
      if (queuedStart.current) return;
      // After a microphone that was slow to open the words were lost there: said so, not "hold the keys".
      const line = slowMic ? micNoteText(slowMic, t) : t("notHeard");
      b.text(line);
      return setMode("error", { error: line });
    }
    if (isBubbleCloseCommand(question) && await hadBubble.current) {
      cancelPreview();
      b.closeBubbleByVoice?.();
      return setMode("idle");
    }
    if (pendingMarks.current) pendingMarks.current.heard = Date.now();
    const early = pictures.current.current;
    passedOn = true;
    void ask(question, { preview: early, speaking }).finally(() => {
      speaking?.restore?.();
      if (early && pictures.current.current === early) cancelPreview();
    });
    } finally {
      if (!passedOn) speaking?.restore?.();
      startQueued();
    }
  }, [ask, cancelPreview, dictT, setMode, stopAudio, t]);
  useEffect(() => {
    const b = okFilowBridge();
    if (!b?.onWake) return;
    const capture = createWakeCapture(b);
    wakeCapture.current = capture;
    const off = b.onWake((s) => void capture.set(s.listening));
    const offDetected = b.onWakeDetected?.((carry) => {
      capture.stop();
      if (wakeSilenceTimer.current) clearTimeout(wakeSilenceTimer.current);
      void startListening("handsfree", carry).then(() => {
        wakeSilenceTimer.current = setTimeout(() => { if (!vad.current?.heardSpeech) void stopListening(false); }, 4000);
      });
    });
    return () => { off(); offDetected?.(); capture.stop(); if (wakeSilenceTimer.current) clearTimeout(wakeSilenceTimer.current); };
  }, [startListening, stopListening]);
  const stopRef = useRef(stopListening);
  stopRef.current = stopListening;
  useEffect(() => {
    const cancelHidden = () => {
      if (document.hidden && panelMic.current) {
        panelMic.current = false;
        void stopRef.current(false);
      }
    };
    document.addEventListener("visibilitychange", cancelHidden);
    return () => document.removeEventListener("visibilitychange", cancelHidden);
  }, []);
  listenAgain.current = () => { if (handsFree.current) void startListening("handsfree"); };
  /**
   * The presenter pressed the badge: the oldest waiting phone question comes out of the desktop app's
   * inbox and is shown, labelled with the device (name, connection, short code) and with where its words
   * would go; it is asked only on their yes, this once. Never while OK Filow is busy or another notice is
   * open (phoneNoticeFree): the question then stays in the inbox.
   */
  const phoneFree = () => phoneNoticeFree({ mode: modeRef.current, noticeOpen: Boolean(noticeRef.current), phoneNoticeOpen: Boolean(phoneNoticeRef.current) });
  const openPhone = async () => {
    const b = okFilowBridge();
    if (!b?.phoneOpen || !phoneFree()) return;
    const p = phonePrompt(await b.phoneOpen().catch(() => null));
    if (!p) return;
    if (!phoneFree()) { b.phoneAskDone?.(p.key, "dropped"); return; }
    phoneOpening.current = p.key;
    // Where it would go: the same choice ask() makes (askRoute), named now, so the yes is for that recipient only.
    let yesFor = "local";
    let who: string | null = null;
    try {
      const route = askRoute(statusRef.current);
      const rec = await out.recipients();
      const named = route !== "local" ? rec && askRouteRecipient(route, rec) : rec?.server ?? null;
      const recipient = named && localServer(named, t("outServer"));
      if (route !== "local" && !recipient) { b.phoneAskDone?.(p.key, "dropped"); return; }
      if (recipient) {
        yesFor = recipient.id;
        who = whoPhrase(recipient, t("outVia"), t("outAnd"), t("outViaPicked"));
      }
    } catch {
      b.phoneAskDone?.(p.key, "dropped");
      return;
    }
    if (phoneOpening.current !== p.key) return; // taken back while this was looked up
    phoneOpening.current = null;
    if (!phoneFree()) { b.phoneAskDone?.(p.key, "dropped"); return; }
    setPhoneNotice({ key: p.key, question: p.question, device: p.device, label: phoneLabel(p, { lan: t("phonePeerLan"), remote: t("phonePeerRemote"), assistant: t("assistantPeer") }), yesFor, who, assistant: p.peer === "assistant" });
  };
  // Unanswered for a minute: counted as ignored (nothing is asked), like the Ignore button.
  useEffect(() => {
    if (!phoneNotice) return;
    const timer = setTimeout(() => { okFilowBridge()?.phoneAskDone?.(phoneNotice.key, "no"); setPhoneNotice(null); }, PHONE_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [phoneNotice]);
  /** The presenter's answer to a phone's question: yes asks it (words only, silently), anything else counts as ignored. */
  const decidePhone = (yes: boolean) => {
    const n = phoneNoticeRef.current;
    if (!n) return;
    setPhoneNotice(null);
    okFilowBridge()?.phoneAskDone?.(n.key, yes ? "yes" : "no");
    const b = okFilowBridge();
    const done = (text: string | null) => { if (n.assistant && assistantKey.current === n.key) { assistantKey.current = null; b?.assistantAnswer?.(n.key, text); } };
    if (yes && n.assistant) assistantKey.current = n.key;
    // The answer goes back once it is whole; an ask that ends without one failed or was stopped.
    if (yes && modeRef.current === "idle") void ask(n.question, { typed: true, phone: { device: n.device, yesFor: n.yesFor, ...(n.assistant ? { assistant: true, answered: done } : {}) } }).finally(() => done(null));
    else if (yes) done(null);
  };
  // Another notice opened (a recipient's, a card picture's): the phone's steps aside, so two never stack.
  useEffect(() => {
    const n = phoneNoticeRef.current;
    if (!notice || !n) return;
    okFilowBridge()?.phoneAskDone?.(n.key, "dropped");
    setPhoneNotice(null);
  }, [notice]);
  // The badge's count, and a question on screen whose device was revoked or lost the right to ask: closed, nothing asked.
  useEffect(() => {
    const b = okFilowBridge();
    if (!b) return;
    void b.phoneCount?.().then((n) => setPhoneWaiting(phoneCount(n))).catch(() => {});
    const offs = [
      b.onPhoneCount?.((n) => setPhoneWaiting(phoneCount(n))) ?? (() => {}),
      b.onPhoneWithdraw?.((key) => { if (phoneNoticeRef.current?.key === key) setPhoneNotice(null); }) ?? (() => {}),
    ];
    return () => offs.forEach((o) => o());
  }, []);
  // Taken back before its notice was up: it never shows. Taken back by the assistant while it is answered: the answer stops.
  useEffect(() => okFilowBridge()?.onPhoneWithdraw?.((key) => {
    if (phoneOpening.current === key) phoneOpening.current = null;
    if (typeof key !== "string" || assistantKey.current !== key) return;
    assistantKey.current = null;
    stopAnswer();
  }), [stopAnswer]);

  /** Hands-free dictation: one phrase into the focused field, after the phrases before it; the mic stays open. */
  const typePhrase = useCallback((text: string) => {
    const b = okFilowBridge();
    const f = flow.current;
    if (!b || !f) return;
    committed.current = f.pending();
    if (!text) return;
    const keys = statusRef.current?.dictationStatus?.chordLabel ?? "";
    b.text(joinTranscript(committed.current, partial.current) || dictT("dictatingHandsFree", { keys }));
    const lang = spoken.current;
    const mine = typingRun.current;
    typing.current = typing.current.then(async () => {
      if (typingRun.current !== mine) return; // Escape or an error came first
      const r = await b.typeText(text, lang, true).catch(() => null);
      if (r?.action === "none") return; // only filler sounds
      if (!r || !r.ok) { setNote(dictT("failed")); setTyped((was) => joinTranscript([was, text], "")); return; }
      if (r.action === "refused") { setNote(dictT("refusedPassword")); if (flow.current === f) { setHeard(""); b.text(dictT("refusedPassword")); } return; }
      if (r.action === "copy") {
        const line = dictT(copiedKey(r.reason), { paste: pasteKeys(statusRef.current?.dictationStatus?.platform ?? "win32") });
        setNote(line);
        if (flow.current === f) b.text(line);
      } else setNote(dictT("typed"));
    });
  }, [dictT]);
  // The pause detector: it ends a hands-free question, and tells a hands-free dictation to type what was said.
  micTick.current = (level, now) => {
    const f = flow.current;
    if (vad.current?.push(level, now)) {
      if (!f) { vad.current = null; void stopRef.current(true); return; }
      vad.current = createVad();
      typePhrase(f.pause(now));
    } else if (f) typePhrase(f.tick(now));
  };

  const setHandsFree = useCallback((on: boolean) => {
    handsFree.current = on;
    setHandsFreeOn(on);
    if (on) void startListening("handsfree");
    else if (purpose.current === "handsfree") void stopListening(false);
  }, [startListening, stopListening]);

  useEffect(() => {
    const b = bridge;
    if (!b) return;
    const offs = [
      b.stt.onResult((r) => {
        if (r.error) return fail(r.error, true);
        if (r.committed) { committed.current.push(r.committed); partial.current = ""; }
        else partial.current = r.partial;
        // The speed baseline: the last words the recognizer gave before the question was asked.
        if ((r.committed || r.partial) && purpose.current !== "dictate" && pendingMarks.current) pendingMarks.current.sttLast = Date.now();
        // Hands-free dictation: the phrase goes to the flow, which hands back what to type now (if anything).
        const f = r.committed ? flow.current : null;
        if (f) { committed.current.pop(); typePhrase(f.committed(r.committed, performance.now())); }
        const live = joinTranscript(committed.current, partial.current);
        setHeard(live);
        if (live || !flow.current) b.text(live);
      }),
      b.onPress((p) => {
        if (lessonTurn.current) return;
        if (p?.upgrade) {
          // The second brief press of a pair: the dictation that just started goes on hands-free.
          dictHandsFree.current = true;
          if (purpose.current === "dictate" && (audio.current || starting.current) && !stopping.current && !flow.current) {
            const f = createPhraseFlow();
            for (const c of committed.current) f.committed(c, performance.now());
            committed.current = f.pending();
            flow.current = f;
            vad.current = createVad();
            if (audio.current?.node.connected) {
              b.text(dictT("dictatingHandsFree", { keys: statusRef.current?.dictationStatus?.chordLabel ?? "" }));
              // Heard as well as seen: the microphone now stays open with the keys up.
              const ds = statusRef.current?.dictationStatus;
              if (ds?.sound || ds?.screenReader) playCue(true);
            }
          }
          return;
        }
        if (handsFree.current) { handsFree.current = false; setHandsFreeOn(false); b.handsFreeOff(); void stopListening(false); }
        dictHandsFree.current = p?.purpose === "dictate" && Boolean(p.handsFree);
        void startListening(p?.purpose === "dictate" ? "dictate" : "talk", undefined, questionHold(p));
      }),
      b.onRelease((p) => {
        if (lessonTurn.current) return;
        if (!shouldStopOnRelease(p?.phase, !queuedStart.current && audio.current?.node.connected === true)) return;
        // The speed baseline's t0 for a spoken question: when the keys went up, on main's clock.
        if (p?.purpose === "talk" && typeof p.at === "number") pendingMarks.current = { ...(pendingMarks.current ?? {}), release: p.at };
        void stopListening(true);
      }),
      b.onCancel(() => void stopListening(false)),
      // The Stop button next to the pointer, or Escape anywhere (the desktop shell tells us).
      b.onStop?.(() => { stopAnswer(); }) ?? (() => {}),
      // The eye, Pause and Resume on the pill next to the pointer, and their shortcuts.
      b.onControl?.((p) => { if (p && (p.action === "eye" || p.action === "pause" || p.action === "resume")) control(p.action); }) ?? (() => {}),
      b.onHandsFree((on) => setHandsFree(Boolean(on))),
      b.onQuickAsk(() => setTimeout(() => typeBox.current?.focus(), 30)),
      b.onLessonEntry?.((turn) => {
        lessonTurn.current = turn;
        setLessonEntry(true);
        setTyped("");
      }) ?? (() => {}),
      b.onLessonEnd?.(() => {
        lessonTurn.current = null;
        setLessonEntry(false);
        if (lessonCapture.current) void stopListening(false);
      }) ?? (() => {}),
      // A part clicked in the 3D model window: ask about it, like a spoken question.
      b.onAskText((text) => { const q = askTextQuestion(text); if (q) void ask(q); }),
      b.agents.onChange(setJobs),
      b.onWelcome((tray) => {
        const key = HOTKEY_LABEL[statusRef.current?.hotkey ?? "ctrl+alt"] ?? "Ctrl + Alt";
        const line = t("welcome").replace("{key}", key);
        void b.configure({ onboarded: true }).then(setStatus);
        if (tray) b.draw([{ kind: "circle", x: tray.x, y: tray.y, r: 26, label: "OK Filow", screen: 1 }]);
        b.text(line);
        setMode("speaking");
        const id = ++run.current;
        void speak(line, id).finally(() => { if (run.current === id) setMode("idle"); });
      }),
      b.agents.onDone((job) => {
        const line = (job.status === "done" ? t("agentDone") : t("agentFailed")).replace("{title}", job.title).replace("{summary}", job.summary);
        b.text(line);
        // Announce only when nothing else is being said or heard.
        if (!audio.current && statusRef.current?.voice !== "off") void speak(line, run.current);
      }),
    ];
    return () => offs.forEach((o) => o());
  }, [shouldStopOnRelease, ask, bridge, control, dictT, fail, setHandsFree, setMode, speak, startListening, stopAnswer, stopListening, t, typePhrase]);

  // The pill follows: the eye as it is now (the effective setting), paused, and whether a stopped answer can be carried on.
  const seesNow = seesScreen(status?.seeScreen, askRoute(status), localScreen);
  useEffect(() => {
    bridge?.pill?.({ sees: seesNow, paused, resumable });
  }, [bridge, seesNow, paused, resumable]);
  // An answer that is over (it ended, a preview took the voice) is not paused.
  useEffect(() => {
    if (mode === "thinking" || mode === "speaking" || !pausedRef.current) return;
    pausedRef.current = false;
    setPaused(false);
    drawClock.current.resume(performance.now());
    speaker.resume();
  }, [mode, speaker]);

  if (!bridge) return <main className="okf-panel"><p>{t("desktopOnly")}</p></main>;
  const c = status;
  const capturing = mode === "opening" || mode === "listening";
  const configure = async (patch: Partial<OkFilowStatus>) => {
    setStatus(await bridge.configure(patch));
    // The recipient follows the settings (provider, model, offline): the notes must name the new one.
    void outRef.current?.recipients();
  };
  /** Redraws the last answer's visuals (they may have been cleared with Escape). */
  const replay = () => {
    const last = lastShown.current;
    if (!last) return;
    bridge.clearVisuals();
    if (last.points.length) bridge.point(last.points, last.avoid);
    if (last.marks.length) bridge.draw(last.marks);
    if (last.cards.length) bridge.cards(last.cards);
    if (last.media) bridge.media?.(last.media);
    if (last.model) bridge.showModel(last.model);
  };
  /** A typed question (the type box, or "Ask again"): to a lesson's draft while one is open, else asked as typed. False: nothing sent. */
  const askTyped = (text: string): boolean => {
    const q = text.trim();
    if (!q || capturing) return false;
    if (lessonTurn.current) { void bridge.lessonDraft?.(lessonTurn.current, q); return true; }
    bridge.hidePanel(); void ask(q, { typed: true });
    return true;
  };
  const hotkey = HOTKEY_LABEL[c?.hotkey ?? "ctrl+alt"] ?? c?.hotkey;
  const ds = c?.dictationStatus;
  const dictHint = ds?.enabled && ds.check.ok ? dictT(ds.mode === "toggle" ? "hintToggle" : "hintHold", { keys: ds.chordLabel }) : "";
  const answering = mode === "thinking" || mode === "speaking";
  // "Look at my screen": the one setting (okFilow.seeScreen in the desktop settings), shown as on or off.
  const route = askRoute(c);
  const sees = seesScreen(c?.seeScreen, route, localScreen);
  // on "Local" the screen leaves only for the user's own server (Settings > Advanced)
  const seeWho = !recipients ? "" : route === "local" ? (recipients.server ? localServer(recipients.server, t("outServer")).names.join("") : "") : joinNames(localNames((route === "freellm" ? recipients.freellm?.names : recipients.ask.names) ?? [], t("freeName")), t("outAnd"));

  return (
    // Escape stops the answer when the panel has the keyboard (the desktop shell does the same from anywhere).
    <main className="okf-panel" onKeyDown={(e) => { if (e.key === "Escape" && stopAnswer()) e.stopPropagation(); }}>
      <header className="okf-head">
        <span className={`okf-dot okf-dot--${mode}`} aria-hidden />
        <h1>OK Filow</h1>
        {/* Phone questions waiting: a count only. Their text shows when the presenter presses this, never by itself. */}
        {phoneWaiting > 0 && !phoneNotice && (
          <button type="button" className="okf-phone-badge" data-testid="phone-badge" title={t("phoneBadgeTitle")} disabled={mode !== "idle" || Boolean(notice)} onClick={() => void openPhone()}>
            {t("phoneBadge").replace("{n}", String(phoneWaiting))}
          </button>
        )}
        <button className="okf-x" aria-label={t("close")} title={t("close")} onClick={() => bridge.hidePanel()}>×</button>
      </header>

      {notice && <OutboundNotice notice={notice} t={t} onDecide={(d) => void out.decide(d)} />}
      {chooseScreenRoute && <section className="okf-notice" role="dialog" aria-labelledby="screen-route-question" tabIndex={-1} ref={screenDialog}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); chooseScreenRoute(null); } }}>
        <h2 id="screen-route-question">{coreText("screenRoute.needed", lang)}</h2>
        {localScreen !== "none" && <p>{coreText("screenRoute.wait", lang)}</p>}
        {(!freeScreenReady || c?.offline) && <p>{coreText("screenRoute.later", lang)}</p>}
        <div className="okf-notice-actions">
          <button type="button" disabled={localScreen === "none"} onClick={() => chooseScreenRoute("local")}>{coreText("screenRoute.local", lang)}</button>
          {freeScreenReady && !c?.offline && <button type="button" onClick={() => chooseScreenRoute("freellm")}>{coreText("screenRoute.free", lang)}</button>}
          <button type="button" onClick={() => chooseScreenRoute(null)}>{coreText("common.close", lang)}</button>
        </div>
      </section>}
      {cuConfirm && (
        <div className="okf-notice" role="alertdialog" aria-labelledby="okf-cu-confirm-title" aria-describedby="okf-cu-confirm-body" tabIndex={-1} data-testid="cu-confirm-dialog"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              bridge.computerUse?.confirm({ nonce: cuConfirm.nonce, confirmed: false, clicked: false });
              setCuConfirm(null);
            }
          }}>
          <h2 id="okf-cu-confirm-title">{t("confirmStepTitle")}</h2>
          <p id="okf-cu-confirm-body">{t("confirmStepBody").replace("{target}", cuConfirm.targetExe || cuConfirm.targetTitle || "app")}</p>
          {cuConfirm.explanation && <p className="okf-notice-more">{cuConfirm.explanation}</p>}
          {cuConfirm.intent && <p className="okf-hint">{cuConfirm.intent}</p>}
          <div className="okf-notice-actions">
            <button type="button" className="okf-notice-keep" onClick={() => {
              bridge.computerUse?.confirm({ nonce: cuConfirm.nonce, confirmed: false, clicked: false });
              setCuConfirm(null);
            }}>{t("confirmStepDeny")}</button>
            <button type="button" className="okf-notice-send" data-testid="cu-confirm-allow" onClick={() => {
              bridge.computerUse?.confirm({ nonce: cuConfirm.nonce, confirmed: true, clicked: true });
              setCuConfirm(null);
            }}>{t("confirmStepAllow")}</button>
          </div>
        </div>
      )}
      {phoneNotice && (
        <div className="okf-notice okf-phone-notice" role="alertdialog" aria-labelledby="okf-phone-title" aria-describedby="okf-phone-body" tabIndex={-1} data-testid="phone-notice"
          ref={phoneBox} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); decidePhone(false); } }}>
          <h2 id="okf-phone-title">{t(phoneNotice.assistant ? "assistantTitle" : "phoneTitle").replace("{device}", phoneNotice.label)}</h2>
          <p className="okf-phone-question">{"«"}{phoneNotice.question}{"»"}</p>
          <p id="okf-phone-body">{phoneNotice.who ? t("phoneOut").replace("{who}", phoneNotice.who) : t("phoneLocal")}{phoneNotice.assistant ? ` ${t("assistantBack")}` : ""}</p>
          <div className="okf-notice-actions">
            <button type="button" className="okf-notice-keep" onClick={() => decidePhone(false)}>{t("phoneIgnore")}</button>
            <button type="button" className="okf-notice-send" onClick={() => decidePhone(true)}>{t("phoneAnswer")}</button>
          </div>
        </div>
      )}

      {/* One live region: the mode and, while something is leaving this PC, who receives it. */}
      <div className="okf-status-row">
        <p className="okf-status" role="status">
          <span>{mode === "acting" && cuState.intent ? t("actingIntent").replace("{intent}", cuState.intent) : t(answering && paused ? "paused" : mode === "thinking" && !asksSee ? "mode_thinkingWords" : (`mode_${mode}` as OkfKey))}</span>
          {answering && asksSee && inkStatus && <span>{coreText(`screenRoute.${inkStatus}`, lang)}</span>}
          <OutboundPill snap={outSnap} t={t} />
        </p>
        {/* Pause or Resume, and Stop: only while there is an answer or action to act on; the row keeps its height, so nothing moves. */}
        <AnswerControls view={{ first: mode === "acting" ? null : answering ? (paused ? "resume" : "pause") : resumable ? "resume" : null, stop: answering || mode === "acting" }} t={t} pauseKey={keyLabel(c?.pauseKey)} timer={<ElapsedTime key={`${answerNo}${mode === "acting" ? "-acting" : ""}`} paused={answering && paused} t={t} />} onAction={(action) => {
          if (action !== "stop") return control(action);
          if (mode === "acting" || cuState.active) { void bridge.computerUse?.stop("panel"); return; }
          // The button goes away once pressed: the keyboard goes to the question box, not nowhere.
          const had = document.activeElement?.getAttribute("data-testid") === "okf-stop";
          if (!stopAnswer()) bridge.stopAnswer?.("panel");
          if (had) typeBox.current?.focus();
        }} />
      </div>
      <p className="okf-hint">
        {c?.hook === "toggle" ? t("hintToggle") : t("hintHold").replace("{key}", hotkey ?? "")}
      </p>
      {c?.hook !== "toggle" && <p className="okf-hint">{t("hintMore")}{dictHint ? ` ${dictHint}` : ""}{hotkey ? ` ${dictT("handsFreeQuestions", { talk: hotkey })}` : ""}</p>}
      {c?.hookPermission && <p className="okf-hint">{t(c.hookPermission === "accessibility" ? "hintMacAccessibility" : "hintMacInput")}</p>}
      {/* Issue #6: the keyboard hook is not registered (Filow keeps trying): say so, and which key works meanwhile. */}
      {c?.hook === "toggle" && c.hookError && !c.hookPermission && <p className="okf-note okf-hookdown" role="status">{t("hookDown").replace("{key}", hotkey ?? "")}</p>}
      {handsFreeOn && (
        <p className="okf-handsfree" role="status">
          {t("handsFreeOn")}
          <button type="button" onClick={() => { bridge.handsFreeOff(); setHandsFree(false); }}>{t("handsFreeStop")}</button>
        </p>
      )}
      {note && <p className="okf-note" role="status">{note}</p>}
      {recovery && <div className="okf-controls" data-recovery={recovery}>
        {recovery === "mic"
          ? <button type="button" onClick={() => typeBox.current?.focus()}>{coreText("practiceFailure.type", lang)}</button>
          : <>
            {recovery === "setup" && bridge.openKeys && <button type="button" onClick={() => void bridge.openKeys?.()}>{coreText("menu.editEnv", lang)}</button>}
            <button type="button" onClick={async () => {
              await configure({ provider: "local" });
              setRecovery(null); setError(""); typeBox.current?.focus();
            }}>{t("brainLocal")}</button>
            <button type="button" onClick={() => bridge.hidePanel()}>{coreText("common.close", lang)}</button>
          </>}
      </div>}
      {offer && !recovery && (
        <div className="okf-controls" data-testid="okf-offer">
          <p className="okf-warn" role="status">{t(`offer_${offer.why}`)}</p>
          {offer.use
            ? <button type="button" data-testid="okf-offer-use" onClick={async () => {
              await configure({ provider: offer.use! });
              setError(""); typeBox.current?.focus();
            }}>{t("offerUse").replace("{choice}", offer.use === "local" ? localAnswersLabel(recipients?.server, t("brainLocal"), t("brainServer")) : t(offer.use === "freellm" ? "brainFree" : "brainCloud"))}</button>
            : offer.why === "cloud" && bridge.openKeys
              ? <button type="button" onClick={() => void bridge.openKeys?.()}>{t("providerFix")}</button>
              : <a href="/settings/local" target="_blank" rel="noreferrer">{t("openSettings")}</a>}
        </div>
      )}
      {problem && (
        <p className="okf-warn" role="alert" data-testid="okf-problem">
          {problem}{" "}
          {bridge.openKeys && <button type="button" className="okf-link okf-problem-fix" data-testid="okf-problem-fix" onClick={() => void bridge.openKeys?.()}>{t("providerFix")}</button>}
        </p>
      )}

      {(heard || answer || error || stopped) && (
        <section className="okf-convo">
          {heard && <p className="okf-q">{heard}</p>}
          {answer && <p className="okf-a">{answer}</p>}
          {answer && mode !== "thinking" && <CopyAnswer text={answer} t={t} className="okf-link" />}
          {stopped && <p className="okf-stopped" data-testid="okf-stopped" role="status">{t("stopped")}</p>}
          {error && <p className="okf-err">{error}{freeDown && <> <a href={FREELLM_DOWNLOAD_URL} target="_blank" rel="noreferrer">{t("freeGet")}</a></>}</p>}
        </section>
      )}

      {sttReady === false && <p className="okf-warn">{t("noStt")} <a href="/settings/local" target="_blank" rel="noreferrer">{t("openSettings")}</a></p>}

      <div className="okf-controls">
        {lessonEntry && <p>{lessonText("lesson.prepared", lang)}</p>}
        {capturing ? <>
          {mode === "listening" && purpose.current === "talk" && <button type="button" data-testid="send-spoken" onClick={() => {
            if (lessonCapture.current && panelMic.current) lessonCapture.current.send = true;
            panelMic.current = false; void stopListening(true);
          }}>{coreText("tour.sendSpoken", lang)}</button>}
          <button type="button" data-testid="stop-mic" onClick={() => { panelMic.current = false; void stopListening(false); }}>{coreText("tour.stopMic", lang)}</button>
        </> : <button type="button" data-testid="start-mic" disabled={sttReady !== true || answering || !!notice} onClick={() => {
          panelMic.current = true;
          void startListening("talk").then(() => { if (!audio.current) panelMic.current = false; });
        }}>{coreText("tour.speak", lang)}</button>}
      </div>
      <form className="okf-type" onSubmit={(e) => {
        e.preventDefault();
        if (askTyped(typed)) setTyped("");
      }}>
        <input ref={typeBox} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t("typePlaceholder")} aria-label={t("typePlaceholder")} />
        <button type="submit" disabled={!typed.trim() || capturing}>{t("ask")}</button>
      </form>
      {/* Off while a lesson draft is open: there the type box edits the draft, and Ask again promises a question. */}
      <RecentQuestions questions={recent} disabled={capturing || answering || lessonEntry} onAsk={askTyped} t={t} />
      <SpeedHistory records={speed} t={t} lang={lang} />
      {/* Always here, in everyday words: whether a question takes the screen with it. */}
      {c && (
        <SeeScreenSwitch on={sees} slow={slowToSee(route, localScreen)} leaves={(screenLeaves(true, route) || (route === "local" && Boolean(recipients?.server))) && Boolean(seeWho)} who={seeWho} t={t} keyLabel={keyLabel(c.eyeKey)}
          onChange={(next) => void configure({ seeScreen: next ? "on" : "off" })} />
      )}
      {bridge.showWhiteboard && <p className="okf-hint okf-board-link"><button type="button" onClick={() => { bridge.showWhiteboard?.(typed.trim()); setTyped(""); }}>{t("whiteboard")}</button> {t("whiteboardHint")}</p>}
      {!lessonEntry && bridge.preparedBoard && <div className="okf-controls"><button type="button" disabled={capturing || answering} onClick={() => void bridge.preparedBoard?.()}>{lessonText("lesson.prepared", lang)}</button></div>}

      <section className="okf-jobs" aria-label={t("agentsTitle")}>
        <h2>{t("agentsTitle")}</h2>
        {jobs.length === 0 && <p className="okf-hint">{t("agentsHint")}</p>}
        {jobs.slice(0, 6).map((j) => (
          <article key={j.id} className={"okf-job okf-job--" + j.status}>
            <header>
              <strong>{j.title}</strong>
              <span className="okf-chip">{t(j.status === "running" ? "agentRunning" : j.status === "done" ? "agentDoneLabel" : j.status === "failed" ? "agentFailedLabel" : "agentStoppedLabel")}</span>
            </header>
            {j.summary && <p>{j.summary}</p>}
            <div className="okf-job-actions">
              {j.artifacts[0] && <button type="button" onClick={() => void bridge.agents.open(j.artifacts[0])}>{t("agentOpen")}</button>}
              <button type="button" onClick={() => void bridge.agents.open(j.dir)}>{t("agentFolder")}</button>
              {j.status === "running"
                ? <button type="button" onClick={() => void bridge.agents.stop(j.id).then(setJobs)}>{t("agentStop")}</button>
                : <button type="button" onClick={() => void bridge.agents.remove(j.id).then(setJobs)}>{t("agentRemove")}</button>}
            </div>
          </article>
        ))}
      </section>

      {c && (
        <section className="okf-settings">
          <label className="okf-row">
            <span>{t("enabled")}</span>
            <input type="checkbox" checked={c.enabled} onChange={(e) => void configure({ enabled: e.target.checked })} />
          </label>
          <label className="okf-row">
            <span>{t("shakeToClose")}</span>
            <input type="checkbox" checked={c.shakeToClose !== false} onChange={e => void configure({ shakeToClose: e.target.checked })} />
          </label>
          <label className="okf-row">
            <span>{t("showAlways")}</span>
            <input type="checkbox" checked={c.showAlways} onChange={(e) => void configure({ showAlways: e.target.checked })} />
          </label>
          <label className="okf-row">
            <span>{t("hotkey")}</span>
            <select value={c.hotkey} onChange={(e) => void configure({ hotkey: e.target.value })} disabled={c.hook === "toggle"}>
              {c.hotkeys.map((h) => <option key={h} value={h}>{HOTKEY_LABEL[h] ?? h}</option>)}
            </select>
          </label>
          {/* The two shortcuts of the pill: a short list each, like the talk keys; said in plain words when Windows refused one. */}
          {c.inkKeys && <KeyChoice label={coreText("menu.ink.draw", lang)} value={c.inkKey ?? c.inkKeys[0]} choices={c.inkKeys} state={c.inkKeyState} others={[c.eyeKey, c.pauseKey].filter((k): k is string => Boolean(k) && k !== "none")} talk={c.hotkey} t={t} onChange={(inkKey) => void configure({ inkKey })} />}
          {c.eyeKeys && <KeyChoice label={t("eyeKeyLabel")} value={c.eyeKey ?? c.eyeKeys[0]} choices={c.eyeKeys} state={c.eyeKeyState} others={[c.inkKey, c.pauseKey].filter((k): k is string => Boolean(k) && k !== "none")} talk={c.hotkey} t={t} onChange={(eyeKey) => void configure({ eyeKey })} />}
          {c.pauseKeys && <KeyChoice label={t("pauseKeyLabel")} value={c.pauseKey ?? c.pauseKeys[0]} choices={c.pauseKeys} state={c.pauseKeyState} others={[c.inkKey, c.eyeKey].filter((k): k is string => Boolean(k) && k !== "none")} talk={c.hotkey} t={t} onChange={(pauseKey) => void configure({ pauseKey })} />}
          <label className="okf-row">
            <span>{t("brain")}</span>
            <select className="okf-select-wide" value={c.offline ? "local" : c.provider} onChange={(e) => void configure({ provider: e.target.value as OkFilowStatus["provider"] })} disabled={c.offline}>
              <option value="local">{localAnswersLabel(recipients?.server, t("brainLocal"), t("brainServer"))}</option>
              <option value="freellm">{t("brainFree")}</option>
              <option value="cloud">{t("brainCloud")}</option>
            </select>
          </label>
          <FreeLlmPanelNotes provider={c.offline ? "local" : c.provider} t={t} />
          <VoiceSettings bridge={bridge} status={c} t={t} configure={configure} lang={lang}
            preview={() => {
              // The sample takes the turn like a new question: the answer stops for good and hands-free does not reopen the mic over it.
              const id = ++run.current;
              if (mode === "speaking" || mode === "thinking") setMode("idle");
              void speaker.speak(t("voiceSample"), id, { voice: "natural", lang });
            }}
            previewSpeed={() => {
              // The chosen voice at the chosen speed, in the interface language; it takes the turn like the sample above.
              const id = ++run.current;
              if (mode === "speaking" || mode === "thinking") setMode("idle");
              void speaker.speak(t("speedSample"), id, { lang });
            }} />
          <label className="okf-row">
            <span>{t("typedVoice")}</span>
            <input type="checkbox" checked={c.typedVoice} onChange={(e) => void configure({ typedVoice: e.target.checked })} />
          </label>
          <label className="okf-row">
            <span>{t("dictation")}{c.dictationStatus ? ` (${c.dictationStatus.chordLabel})` : ""}</span>
            <input type="checkbox" checked={c.dictation} onChange={(e) => void configure({ dictation: e.target.checked })} />
          </label>
          <div className="okf-row">
            <span>{t("color")}</span>
            <span className="okf-swatches" role="radiogroup" aria-label={t("color")}>
              {COLORS.map((col) => (
                <button key={col} type="button" role="radio" aria-checked={c.color === col} aria-label={col} title={col}
                  className={"okf-swatch" + (c.color === col ? " okf-swatch--on" : "")} style={{ background: col }}
                  onClick={() => void configure({ color: col })} />
              ))}
            </span>
          </div>
          <label className="okf-row">
            <span>{t("agentCli")}</span>
            <select value={c.agentCli ?? "auto"} onChange={(e) => void configure({ agentCli: e.target.value })}>
              <option value="auto">{t("agentCliAuto")}</option>
              <option value="codex">Codex</option>
              <option value="claude">Claude Code</option>
            </select>
          </label>
          <label className="okf-row">
            <span>{t("allowScreenshots")}</span>
            <input type="checkbox" checked={c.allowScreenshots === true} onChange={(e) => void configure({ allowScreenshots: e.target.checked })} />
          </label>
          <label className="okf-row">
            <span>{t("answerLog")}</span>
            <input type="checkbox" checked={c.answerLog === true} onChange={(e) => void configure({ answerLog: e.target.checked })} />
          </label>
          {driverAsset && <>
            <label className="okf-row">
              <span>{t("computerUse")}</span>
              <input type="checkbox" checked={c.computerUse === true && !c.offline} disabled={c.offline} onChange={(e) => void configure({ computerUse: e.target.checked })} />
            </label>
            <p className="okf-hint">{t("computerUseHint")}</p>
          </>}
          {c.computerUse && driverAsset && (driverAsset.available || driverAsset.installed) && <div>
            <label className="okf-row">{t("driverLabel")}
              <select value={c.computerUseDriver ?? "filow"} disabled={driverBusy || cuState.active}
                onChange={(e) => void configure({ computerUseDriver: e.target.value === "agent-desktop" ? "agent-desktop" : "filow" })}>
                <option value="filow">Filow</option>
                {driverAsset.installed && <option value="agent-desktop">agent-desktop</option>}
              </select>
            </label>
            <p className="okf-hint">agent-desktop v1.3.1 · Apache-2.0 · {driverAsset.bytes.toLocaleString()} B<br />SHA256 <code style={{ overflowWrap: "anywhere" }}>{driverAsset.sha256}</code></p>
            <button type="button" disabled={driverBusy || cuState.active || (!driverAsset.installed && c.offline)} onClick={async () => {
              setDriverBusy(true);
              try {
                const result = await bridge.computerUse?.asset?.(driverAsset.installed ? "remove" : "install");
                if (result) setDriverAsset(result);
                setStatus(await bridge.status());
              } catch (e) { fail(String(e)); } finally { setDriverBusy(false); }
            }}>{t(driverAsset.installed ? "driverRemove" : "driverDownload")}</button>
          </div>}
          <MemorySettings bridge={bridge} status={c} t={t} configure={configure} lang={lang} learned={learned} />
          {c.answerLog && <div className="okf-row">
            <button type="button" className="okf-link" onClick={() => void okFilowBridge()?.deleteAnswers().then((n) => setNote(t("answersDeleted").replace("{n}", String(n))))}>{t("deleteAnswers")}</button>
          </div>}
          <div className="okf-row">
            <span>{t("answerDir")}</span>
            <button type="button" className="okf-link" title={c.answerDir || ""} onClick={() => void okFilowBridge()?.pickAnswerDir().then(setStatus).catch((e) => fail(String(e?.message ?? e)))}>
              {c.answerDir ? c.answerDir.split(/[\\/]/).pop() : t("answerDirPick")}
            </button>
          </div>
          <div className="okf-row">
            <button type="button" className="okf-link" onClick={() => okFilowBridge()?.clearVisuals()}>{t("clearVisuals")}</button>
            <button type="button" className="okf-link" disabled={!lastShown.current} onClick={replay}>{t("replay")}</button>
            <button type="button" className="okf-link" onClick={() => void okFilowBridge()?.openAnswers().then((ok) => { if (!ok) setNote(t("answerDirNone")); })}>{t("openAnswers")}</button>
          </div>
          <button type="button" className="okf-link" onClick={() => { idleRead.current.cancel(); history.current = []; saveHistory([]); turn.current.discard(); setResumable(false); setRecent(recentQuestions([])); clearSpeed(); setNote(t("historyCleared")); }}>{t("clearHistory")}</button>
          {askRoute(c) === "cloud" && recipients && <p className="okf-note">{t(sees ? "cloudNote" : "cloudNoteWords").replace("{who}", whoPhrase(recipients.ask, t("outVia"), t("outAnd"), t("outViaPicked")))}</p>}
          {voiceRoute(c) === "cloud" && recipients && <p className="okf-note">{t("voiceNote").replace("{who}", whoPhrase(recipients.voice, t("outVia"), t("outAnd"), t("outViaPicked")))}</p>}
          {c.offline && <p className="okf-note">{t("offlineNote")}</p>}
          <ConsentList consent={c.consent} t={t} onForget={(key) => void out.forget(key)} />
        </section>
      )}
    </main>
  );
}
