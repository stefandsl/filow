import { pictureState, cancelPictureRead, dropPictureRead, followHistoryRead, type HistoryRead, type PictureRead } from "./picture-state";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { isLoopback } from "./media";
import { readRoles } from "@/lib/modelRoles/store";
import { startImageTiming } from "./ollama-image-timing";
import { withLocalDate } from "../../../desktop/prompt-date";
import { isOfflineError } from "@/lib/offlineError";
// OK Filow answer providers. Local: the screen helper the setup for this computer chose
// (packages/core/src/profile.ts), in Ollama; nothing leaves the PC. Cloud: OpenRouter multimodal,
// only when the user picked it. An explicit choice never falls back to the other provider; errors
// go back to the bubble.
import { isPhoneQuestionForModel, isSetupPreference, resolveSetup, type ResolvedSetup } from "@filow/core";
import { OLLAMA_URL, clefTarget } from "@/lib/decide/clef";
import { openRouterHeaders, openRouterChatUrl, reasoningFor, withProvider } from "@/lib/openrouter";
import { WHITEBOARD_MODELS, isWhiteboardModel } from "@/lib/whiteboard/models";
import { askRecipient, consentKey, freellmRecipient, type Recipient } from "./outbound";
import { freellmStream, requireFreeLlm } from "@/lib/freellm";
import { detectedGpu, gpuInfo, machineInfo, powerSaverActive, type GpuInfo } from "@/lib/sysinfo";
import { buddySystemPrompt, trimHistory, withScreenNote, type BuddyScreen, type BuddyTurn } from "./prompt";
import { wantsDrawing } from "./visuals";
import { drawModelFor, type DrawTask } from "./drawModels";
import { isPointOnly } from "./pointer";
import { pinHelper, type PinOptions } from "@/lib/modelRoles/helper";
import { mark as markTiming, takeOllamaDone, logAppBuiltWords, logLocalDispatch, logLocalRead, type LocalReadKind, type ServerTiming } from "./timing";
import type { Place } from "@/lib/modelRoles/resolve";
import { t } from "@filow/core";
import { answerLang } from "./lang";
import { parseBuddyAnswer } from "./prompt";
import { checkRuntime } from "../../../desktop/ollama-runtime";
import { LOCAL_MODELS } from "@/lib/localModels";
export { LOCAL_CONTEXT } from "./local-runner";
import { localRunnerOptions, prepareLocalChat, prepareHistoryRead, preparePictureRead, type LocalChatTurn } from "./local-runner";
import { isSimpleLocatorQuestion, isSmallScreenHelper, localTargetPrompt, pictureLocatorQuestion, markedPictureQuestion, markedPictureSystem } from "./local-target-prompt";
import { LEARN_SYSTEM, memoryBlock } from "./memory";

export type BuddyProviderId = "local" | "cloud" | "freellm";

export type BuddyAskRequest = {
  userInk?: boolean;
  question: string;
  /** JPEG data URLs, one per display, in screen order. */
  images: string[];
  screens: BuddyScreen[];
  history?: BuddyTurn[];
  language?: string;
  /** Interface language for app-built text, independent of the model's spoken-language setting. */
  uiLanguage?: string;
  /** Language resolved from the original question before screen context is appended. */
  requestLanguage?: string;
  /** Server-only: a simple locator with a named UIA target. HTTP callers cannot set this. */
  knownTarget?: boolean;
  provider?: string;
  /** Consent key the caller holds for a cloud send ("ask:openrouter/google"); set from the request header. */
  consent?: string;
  /** the setup preference the user chose in Settings ("auto", "lite", ...); absent = "auto" */
  setup?: string;
  /** "Look at my screen" in the OK Filow panel: true or false is the user's choice; absent, the setup for this computer decides. */
  sees?: boolean;
  /**
   * What Windows says is on each screen (name and rectangle on the 0-1000 grid, lib/buddy/ground.ts),
   * read by the desktop shell with the screenshot. Used by the ask route to put points and boxes on
   * the real thing; it is never part of a prompt and is not forwarded to any provider.
   */
  elements?: unknown;
  /** Resume after Stop: the conversation ends with the part of the answer the user saw, and the model carries on from it (lib/buddy/prompt.ts resumeQuestion). */
  resume?: boolean;
  /**
   * "Remember things about me": the facts the desktop app picked for this question (lib/buddy/memory.ts).
   * Set by the ask route only after its own checks; added to the answer's system prompt, never to a
   * caller's own task (a shape).
   */
  memory?: string[];
};

/**
 * A caller with its own task (the whiteboard lesson, lib/whiteboard/generate.ts) gives its own system
 * prompt, a JSON schema for the answer and a length limit. Set by server code only, never read from
 * a request body. The consent lock and the provider choice in askBuddy apply unchanged.
 */
/** `model`: the cloud model for this call when it is not OK Filow's own (the whiteboard may name its own); consent is then asked for that model's maker. */
/** `pictures: false`: the screenshots stay out of this call (a drawing needs none). */
export type AskShape = { system: string; format?: unknown; maxTokens?: number; temperature?: number; model?: string; pictures?: boolean };

/** What OK Filow runs on "Answers from: Local": the model, and whether it is shown the screenshot. */
/** `pointer`: a second model on this PC that places the points for it (lib/buddy/pointer.ts); only with pictures. */
/** `at` / `pointerAt`: the user's server or address the model runs on (Settings, per task); absent = OLLAMA_URL. */
export type LocalHelper = { model: string; pictures: boolean; pointer?: string; at?: Place; pointerAt?: Place };

export const NO_LOCAL_HELPER =
  'This computer has too little memory for OK Filow to answer on this PC. To get answers from online instead, choose FreeLLMAPI or Cloud under "Answers from" in the OK Filow panel.';
export const OLLAMA_TOO_SLOW =
  'OK Filow got no answer on this PC within 3 minutes: the AI that runs it here is busy, often because the larger AI that checks your points is using the graphics card. Try again after the take, or choose FreeLLMAPI or Cloud under "Answers from" in the OK Filow panel.';
export const NO_LOCAL_HELPER_DISK =
  'There is not enough free disk space for OK Filow to answer on this PC (it needs about 6 GB free). Free some space, or choose FreeLLMAPI or Cloud under "Answers from" in the OK Filow panel to get answers from online.';

/**
 * Drawings and 3D models: the 2B loops and writes broken JSON (measured), so a bigger model the user
 * installed draws. Gemma 4 E4B first: on an 8 GB RTX 3070 it drew 16 of 16 pictures in 1.3 to 3.2 s
 * (9 to 12 s when it had to be loaded first), Qwen3-VL 8B 7 of 8 in 15 to 110 s
 * (G:/FILOW/tmp/v17-parity/FINDINGS.md, 2026-11-12).
 */
export const BUDDY_DRAW_MODELS = ["gemma4:e4b", "qwen3-vl:8b", "qwen3-vl:4b"];
/**
 * A question that may end in a drawing but is answered with the screenshot ("explain this with a
 * diagram"): the model that points best comes first. Gemma 4 E4B reads the screen well but put its
 * points 40 to 70 pixels off (2 of 22 inside the target, Qwen3-VL 8B 20 of 22, same measurement).
 */
export const BUDDY_VISUAL_MODELS = ["qwen3-vl:8b", "qwen3-vl:4b", "gemma4:e4b"];
/** A question that may end in a drawing or a model: the loose English and Italian words, and a plain request to draw in any of the five languages. */
export const wantsVisual = (q: string) => /\b(draw|drawing|sketch|diagram|illustrat\w*|3d|model|disegn\w*|schema|modello)\b/i.test(q) || wantsDrawing(q) !== null;

/**
 * The local model and mode for one question: the setup's screen helper (setupChoices), the same
 * model its downloads fetched, so OK Filow never asks Ollama for a model the setup did not install
 * nor answers from pictures where the setup chose text. On Best quality a drawing goes to a bigger
 * picture model when the user installed one. BUDDY_LOCAL_MODEL (developers) overrides all of it.
 */
export function localHelper(setup: Pick<ResolvedSetup, "active" | "choices">, installed: string[], question: string, configured = process.env.BUDDY_LOCAL_MODEL, sees?: boolean): LocalHelper {
  if (configured) return { model: configured, pictures: sees ?? true };
  const h = setup.choices.screenHelper;
  if (h.mode === "none" || !h.model) throw new Error(h.lacking === "disk" ? NO_LOCAL_HELPER_DISK : NO_LOCAL_HELPER);
  // The narrow "where is it" question goes to the model that places points, when the setup has one.
  if (h.pointer && h.mode === "picture" && sees !== false && isPointOnly(question)) return { model: h.pointer, pictures: true };
  // A setup with a pointing model already answers with the bigger model: no detour, and no model swapped in for one drawing.
  if (h.mode === "picture" && setup.active === "advanced" && !h.pointer && wantsVisual(question)) {
    const names = new Set(installed.flatMap((n) => [n, n.replace(/:latest$/, "")]));
    // a plain request for a picture (answered without the screenshot, lib/buddy/draw.ts) or an answer that sees the screen
    const big = (wantsDrawing(question) ? BUDDY_DRAW_MODELS : BUDDY_VISUAL_MODELS).find((m) => names.has(m));
    if (big) return { model: big, pictures: sees ?? true };
  }
  // The user's own choice in the panel ("Look at my screen") comes before what the setup would pick.
  const pictures = sees ?? h.mode === "picture";
  return { model: h.model, pictures, ...(h.pointer && pictures ? { pointer: h.pointer } : {}) };
}

/** The Ollama tags installed on this PC; undefined when Ollama does not answer within 3 s. */
export async function installedModels(signal?: AbortSignal): Promise<string[] | undefined> {
  try {
    const timeout = AbortSignal.timeout(3000);
    const res = await fetch(`${OLLAMA_URL()}/api/tags`, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!res.ok) return;
    const json = (await res.json()) as { models?: Array<{ name: string }> };
    return (json.models ?? []).map((m) => m.name);
  } catch {
    return undefined;
  }
}

/** The setup for this computer under the user's preference: the rule Settings and the downloads use. */
export async function serverSetup(preference?: unknown, installed?: string[]): Promise<ResolvedSetup> {
  return resolveSetup(isSetupPreference(preference) ? preference : "auto", machineInfo(await gpuInfo(), installed));
}

/**
 * The local helper for a question under the user's setup preference, with the models the user chose
 * per task in Settings (lib/modelRoles/helper.ts); throws when none fits, saying why.
 */
/** `pins: false`: the setup's own choice on this PC only (no yes was given for the user's server). */
export async function resolveLocalHelper(preference: unknown, question: string, sees?: boolean, task: PinOptions["task"] = "okfilowAnswers", pins: boolean | PinOptions["roles"] = true, inventory?: string[]): Promise<LocalHelper> {
  const see = typeof sees === "boolean" ? sees : undefined;
  if (process.env.BUDDY_LOCAL_MODEL) return localHelper(await serverSetup(preference, []), [], question, undefined, see);
  const installed = inventory ?? await installedModels() ?? [];
  const setup = await serverSetup(preference, installed);
  let auto: LocalHelper | Error;
  try {
    auto = localHelper(setup, installed, question, undefined, see);
  } catch (e) {
    auto = e instanceof Error ? e : new Error(String(e));
  }
  if (!pins) {
    if (auto instanceof Error) throw auto;
    return auto;
  }
  return pinHelper(auto, { task, pointOnly: isPointOnly(question), setupPointer: setup.choices.screenHelper.pointer ?? null, sees: see, ...(typeof pins === "object" ? { roles: pins } : {}) });
}

/**
 * Below this much graphics memory the local decision model fills the card on its own: Clef Flash is
 * 14.4 GB, 5.2 GB of it on an 8 GB RTX 3070 (7.1 of 8 GB used, measured). Loading OK Filow's helpers
 * ahead of a question (Gemma 4 E4B about 4.8 GB, lfm3-vl 1.5 GB) then pushes it out, and the next
 * take starts with "Reloading the local model" (G:/FILOW/tmp/evict2-ollama, 2026-11-13).
 */
export const WARM_MIN_VRAM_GB = 12;

/**
 * Whether loading OK Filow's helpers on this PC now would push the decision model out of the
 * graphics card: a card with its own memory under WARM_MIN_VRAM_GB, and the decision model installed
 * here (a take can run on it) rather than on the user's own server.
 */
export function warmEvictsDecision(gpu: Pick<GpuInfo, "kind" | "vramTotalGb" | "ollama">, decision: { model: string | null; server: Place["server"] }, installed: string[]): boolean {
  if (gpu.ollama === false || gpu.kind !== "discrete" || gpu.vramTotalGb == null || gpu.vramTotalGb >= WARM_MIN_VRAM_GB) return false;
  if (decision.server || !decision.model) return false;
  const want = decision.model.replace(/:latest$/, "");
  return installed.some((n) => n.replace(/:latest$/, "") === want);
}

function warmRunner(model: string, at?: Place, signal?: AbortSignal) {
  const base = at?.base ?? OLLAMA_URL();
  const options = localRunnerOptions(model, base);
  if (isSmallScreenHelper(model) && !at?.server && isLoopback(new URL(base).hostname)) logLocalDispatch("load", options);
  return fetch(`${base}/api/generate`, {
    method: "POST",
    signal: signal ?? AbortSignal.timeout(180_000),
    headers: { "Content-Type": "application/json", ...at?.headers },
    body: JSON.stringify({ model, keep_alive: "30m", options }),
  });
}

/**
 * Loads the setup's screen helper and keeps it loaded for 30 minutes (empty prompt: Ollama only loads).
 * On a small graphics card that the decision model needs whole (warmEvictsDecision), the models on
 * this PC are not loaded ahead: the first question loads its own, and the take keeps its model.
 */
export async function warmLocalModel(preference?: unknown, expected: { language?: string; sees?: boolean; readAhead?: boolean; signal?: AbortSignal } = {}): Promise<{ model: string | null; ok: boolean; skipped?: "decision-model" }> {
  const startupTimeout = AbortSignal.timeout(240_000); // desktop startOllama's full startup window
  const startup = expected.signal ? AbortSignal.any([expected.signal, startupTimeout]) : startupTimeout;
  let installed = await installedModels(startup);
  const resolve = () => resolveLocalHelper(preference, "", expected.sees, "okfilowAnswers", true, installed ?? []);
  let helper: LocalHelper | undefined;
  try {
    if (!installed && isLoopback(new URL(OLLAMA_URL()).hostname)) {
      // A reachable pinned answer server can warm even while this PC's Ollama is down.
      const source = (await readRoles()).pins.okfilowAnswers?.source;
      if (source && source !== "local") helper = await resolve().catch(() => undefined);
      if (!helper?.at?.server) {
        helper = undefined;
        for (let ms = 250; !installed; ms = Math.min(4000, ms * 2)) {
          await delay(ms, undefined, { signal: startup });
          installed = await installedModels(startup);
        }
      }
    }
    startup.throwIfAborted();
    helper ??= await resolve();
  } catch {
    return { model: null, ok: false };
  }
  const { model, pictures, pointer, at, pointerAt } = helper;
  // Only a model on this PC shares its graphics card; one on the user's own server is still loaded ahead.
  const here = (p?: Place) => !p?.server;
  let keepCard = false;
  let cpuOnly = false;
  if (here(at) || (pointer && here(pointerAt))) {
    const [gpu, decision] = await Promise.all([gpuInfo(), clefTarget()]);
    cpuOnly = !gpu.ollama;
    keepCard = warmEvictsDecision(gpu, decision, installed ?? []);
  }
  // The small model that places the points is loaded too, so the first point does not wait for it. Its failure is not the answer's.
  const timeout = AbortSignal.timeout(180_000);
  const signal = expected.signal ? AbortSignal.any([expected.signal, timeout]) : timeout;
  if (pointer && (!here(pointerAt) || (installed && !keepCard))) void warmRunner(pointer, pointerAt, signal).catch(() => null);
  if (keepCard && here(at)) return { model, ok: false, skipped: "decision-model" };
  try {
    const res = await warmRunner(model, at, signal);
    if (res.ok && expected.readAhead && !signal.aborted && pictures && expected.sees !== false
      && cpuOnly && isSmallScreenHelper(model) && !at?.server && process.env.BUDDY_LOCAL_THINK !== "1"
      && !await powerSaverActive()) {
      const screens = [{ index: 1, width: 0, height: 0, cursor: true }];
      const system = withLocalDate(buddySystemPrompt(screens, expected.language ?? "", { pictures: true }), new Date());
      await prepareLocalChat(model, at?.base ?? OLLAMA_URL(), undefined, system,
        { "Content-Type": "application/json", ...at?.headers }, signal);
    }
    return { model, ok: res.ok };
  } catch {
    return { model, ok: false };
  }
}

/**
 * Online screen answers. Default: GPT-6 Luna, 100% inside the target on the 40 pointing screens in
 * the paid P0 run (14/11/2026; Gemini 2.5 Flash 16%). A different maker than before: the notice and
 * the yes are per maker, so a yes given to Google does not cover it (lib/buddy/outbound.ts).
 */
export const BUDDY_CLOUD_MODEL =() => process.env.BUDDY_CLOUD_MODEL || "openai/gpt-6-luna";

/** The online model of a drawing task (lib/buddy/drawModels.ts): never BUDDY_CLOUD_MODEL, which stays for screen answers. */
export const drawCloudModel = (task: DrawTask): string => drawModelFor(task);

/**
 * Offline mode means local, except that an explicit FreeLLMAPI request stays FreeLLMAPI so it is
 * refused with a reason (askBuddy) instead of answered somewhere the user did not pick; otherwise
 * the request's choice, else BUDDY_PROVIDER, else local.
 */
export function resolveBuddyProvider(requested?: string): BuddyProviderId {
  if (requested === "freellm") return "freellm";
  if (process.env.FILOW_OFFLINE === "1") return "local";
  if (requested === "local" || requested === "cloud") return requested;
  return process.env.BUDDY_PROVIDER === "cloud" ? "cloud" : "local";
}

/**
 * Ollama's Qwen3-VL tags are the Thinking build: they think for 300-2800 hidden tokens even with
 * think:false (measured 30-97 s per answer on an RTX 3070). An already-closed think block as the
 * start of the reply skips it: the first word arrives in about 0.2 s once the model is loaded.
 */
export function noThinkPrefill(model: string): Array<{ role: "assistant"; content: string }> {
  return model.startsWith("qwen3-vl") ? [{ role: "assistant", content: "<think>\n\n</think>\n\n" }] : [];
}

const base64Of =(dataUrl: string) => dataUrl.slice(dataUrl.indexOf(",") + 1);

/** Reads newline-delimited chunks from a fetch body. */
async function* lines(body: ReadableStream<Uint8Array>, timing?: ServerTiming | null): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.byteLength) markTiming(timing, "ollamaRawChunk");
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) yield line;
    }
  }
  if (buffer.trim()) yield buffer.trim();
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

/** `timing`: the speed baseline's marks of the main answer (lib/buddy/timing.ts); only route.ts's main answer calls pass it. */
export async function* askOllama(req: BuddyAskRequest, signal?: AbortSignal, helper?: LocalHelper, shape?: AskShape, timing?: ServerTiming | null): AsyncGenerator<string> {
  const chosen = helper ?? (await resolveLocalHelper(req.setup, req.question, req.sees));
  const requestDate = new Date();
  const minimum = LOCAL_MODELS.find(m => m.name === chosen.model.replace(/:latest$/, ""))?.minOllama;
  const runtime = await checkRuntime(chosen.at?.base ?? OLLAMA_URL(), chosen.at?.headers, signal, minimum);
  if (signal?.aborted) return;
  if (runtime.state !== "ready") throw new Error(t(runtime.state === "old" ? "local.runtimeOld" : "local.runtimeUnavailable", answerLang(req.question, req.language), { v: runtime.minimum }));
  // Internal structured-output and pointing calls have their own validation.
  if (shape || isPointOnly(req.question)) { yield* askOllamaOnce(req, signal, chosen, shape, timing, requestDate); return; }
  for (let attempt = 0; attempt < 2; attempt++) {
    let raw = "";
    try {
      for await (const piece of askOllamaOnce(req, signal, chosen, shape, timing, requestDate)) {
        raw += piece;
        yield piece;
      }
    } catch (error) {
      if (!(error instanceof EmptyLocalStream)) throw error;
    }
    if (signal?.aborted) return;
    const parsed = parseBuddyAnswer(raw, req.screens);
    if (/[\p{L}\p{N}]/u.test(parsed.text)) return;
    const marks = [...parsed.points, ...parsed.marks];
    if (marks.length) {
      const label = marks.find(mark => mark.label.trim())?.label;
      const language = answerLang(req.question, req.language, req.uiLanguage);
      logAppBuiltWords(timing);
      yield `\n[POINT:]\n[APP_WORDS:${language}]` + (label ? t("local.pointerLabel", language, { label }) : t("local.pointerHere", language));
      return;
    }
    // Preserve completed marks, but close any unfinished tag before the next response/message.
    yield "\n[POINT:]\n";
  }
  yield t("local.noAnswer", answerLang(req.question, req.language));
}

class EmptyLocalStream extends Error {}

export async function pictureHelper(setup: unknown, sees?: boolean, chosen?: LocalHelper) {
  if (sees === false || !isLoopback(new URL(OLLAMA_URL()).hostname)) return;
  const roles = chosen ? undefined : await readRoles();
  if (roles?.pins.okfilowAnswers && roles.pins.okfilowAnswers.source !== "local") return;
  // A speculative answer does not need to contact the model that places points.
  const answerRoles = roles && { ...roles, pins: { okfilowAnswers: roles.pins.okfilowAnswers } };
  const helper = chosen ?? await resolveLocalHelper(setup, "", sees, "okfilowAnswers", answerRoles);
  if (!helper.pictures || helper.at?.server || !isSmallScreenHelper(helper.model)
    || !isLoopback(new URL(helper.at?.base ?? OLLAMA_URL()).hostname)
    || (await detectedGpu()).ollama || await powerSaverActive()) return;
  return helper;
}

const pictureLead = "This is the screen now.";

function pictureMessages(system: string, history: { role: string; content: string }[], images: string[]) {
  return [{ role: "system", content: system }, ...history, { role: "user", content: pictureLead, images }];
}

export async function readPicture(req: BuddyAskRequest, signal: AbortSignal, chosen?: LocalHelper) {
  if (signal.aborted) return;
  dropPictureRead();
  const read: PictureRead = { controller: new AbortController(), until: Date.now() + 180_000 };
  pictureState.filowPictureRead = read;
  try {
    if (req.provider !== "local" || req.userInk || !req.images.length) return;
    const helper = await pictureHelper(req.setup, req.sees, chosen);
    const stop = AbortSignal.any([signal, read.controller.signal]);
    if (!helper || stop.aborted) return;
    for await (const _part of askOllamaOnce(req, stop, helper, undefined, undefined, new Date(), read)) { /* no generated words */ }
  } catch { delete read.key; }
  finally {
    read.finished = true;
    if ((!read.key || signal.aborted) && pictureState.filowPictureRead === read) delete pictureState.filowPictureRead;
  }
}

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const startKey = (base: string, model: string, system: string, history: { role: string; content: string }[]) => digest([base, model, system, history]);

/**
 * Between two questions: reads what the next question to the local helper will start with, the system
 * prompt and the history as they are now, so that only its picture and words are left to read.
 */
export async function readHistory(req: BuddyAskRequest, signal: AbortSignal, chosen?: LocalHelper) {
  const picture = pictureState.filowPictureRead;
  if (signal.aborted || (picture && picture.until > Date.now())) return;
  followHistoryRead();
  const read: HistoryRead = { controller: new AbortController() };
  pictureState.filowHistoryRead = read;
  const stop = AbortSignal.any([signal, read.controller.signal, AbortSignal.timeout(180_000)]);
  let ready: Awaited<ReturnType<typeof prepareHistoryRead>>;
  try {
    if (req.provider !== "local") return;
    const helper = await pictureHelper(req.setup, req.sees, chosen);
    if (!helper || stop.aborted) return;
    const base = helper.at?.base ?? OLLAMA_URL();
    const headers = { "Content-Type": "application/json", ...helper.at?.headers };
    const system = withLocalDate(pictureSystem(req, true), new Date());
    const history = trimHistory(req.history ?? []).map((t) => ({ role: t.role, content: t.text }));
    read.key = startKey(base, helper.model, system, history);
    const turn = { question: "", history, imageCount: 0, readKey: read.key };
    ready = await prepareHistoryRead(helper.model, base, turn, system, headers, stop);
    if (!ready || !history.length) return;
    // A question that came during the system read brings the history itself.
    if (read.followed) return ready.drop();
    stop.throwIfAborted();
    logLocalDispatch("history", ready.options, turn);
    const response = await fetch(`${base}/api/chat`, {
      method: "POST", headers, signal: stop, redirect: "error",
      body: JSON.stringify({ model: helper.model, stream: false, think: false, keep_alive: "30m",
        options: { ...ready.options, num_predict: 1 }, messages: [{ role: "system", content: system }, ...history] }),
    });
    const done = response.ok ? await response.json() : undefined;
    if (!done?.done || done.error) throw new Error("history incomplete");
    logLocalRead("history", undefined, done);
    if (read.followed) ready.followed();
    else ready.completed(done.prompt_eval_count, done.prompt_eval_cached_count, done.eval_count);
  } catch { ready?.drop(); }
  finally { if (pictureState.filowHistoryRead === read) delete pictureState.filowHistoryRead; }
}

async function* askOllamaOnce(req: BuddyAskRequest, signal?: AbortSignal, helper?: LocalHelper, shape?: AskShape, timing?: ServerTiming | null, requestDate = new Date(), reading?: PictureRead): AsyncGenerator<string> {
  const chosen = helper ?? (await resolveLocalHelper(req.setup, req.question, req.sees));
  const model = chosen.model;
  const pictures = shape?.pictures ?? chosen.pictures;
  const marked = req.userInk === true && pictures && req.images.length > 0;
  const targetPrompt = !marked && !shape && !isPointOnly(req.question) && !isPhoneQuestionForModel(req.question)
    ? localTargetPrompt(req, model, pictures) : null;
  const history = trimHistory(req.history ?? []).map((t) => ({ role: t.role, content: t.text }));
  const images = pictures ? req.images.map(base64Of) : [];
  const base = chosen.at?.base ?? OLLAMA_URL();
  const memory = memoryBlock(req.memory);
  const locator = !shape && !targetPrompt && !req.knownTarget && !chosen.at?.server && isLoopback(new URL(base).hostname)
    && isSmallScreenHelper(model) && req.language === "en" && images.length === 1 && req.screens.length === 1
    && req.screens[0].index === 1 && !history.length && !memory && /^where is\b/i.test(req.question)
    && isSimpleLocatorQuestion(req.question);
  const text = shape ? req.question : marked ? markedPictureQuestion(req.question) : targetPrompt?.question
    ?? (locator ? pictureLocatorQuestion(req.question) : withScreenNote(req.question, pictures, req.language));
  // The full small-helper prompt stays byte-identical when a question recalls a fact.
  const factsWithQuestion = !!memory && isSmallScreenHelper(model) && !shape && !targetPrompt;
  const question = factsWithQuestion ? `${memory.trimStart()}\n\n${text}` : text;
  const system = withLocalDate(shape?.system ?? (targetPrompt?.system ?? pictureSystem(req, pictures)) + (factsWithQuestion ? "" : memory), requestDate);
  const headers = { "Content-Type": "application/json", ...chosen.at?.headers };
  const timeout = AbortSignal.timeout(180_000);
  const run = timing?.run; // a retry keeps its run id, though only the first reply is timed
  if (timing?.marks.ollamaFirstByte !== undefined) timing = null;
  let kind: LocalReadKind | undefined;
  let readImageTime: ReturnType<typeof startImageTiming>;
  const turn: LocalChatTurn = { run, question, history, imageCount: images.length, screens: req.screens };
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let res: Response;
  try {
    markTiming(timing, "ollamaSent");
    // Only numeric screen indices belong to the fixed prompt, including for direct HTTP callers.
    const reusable = isSmallScreenHelper(model) && !shape && !targetPrompt && pictures && !chosen.at?.server && !isPointOnly(req.question)
      && !isPhoneQuestionForModel(req.question) && req.screens.every(screen => Number.isInteger(screen.index))
      && !(await detectedGpu()).ollama;
    turn.readKey = reusable && isLoopback(new URL(base).hostname) ? startKey(base, model, system, history) : undefined;
    followHistoryRead(turn.readKey);
    const pending = pictureState.filowPictureRead;
    const prefix = pending && reusable && !marked && !locator && images.length && isLoopback(new URL(base).hostname)
      ? pictureMessages(system, history, images) : undefined;
    const key = prefix && digest([base, model, req.screens, prefix]);
    const match = !!key && key === pending?.key && pending.until > Date.now();
    if (reading && (!prefix || pending !== reading)) return;
    if (!reading && pending) {
      if (!match) dropPictureRead();
      else {
        // Consume once. A later turn can still abort a picture being read ahead of this answer.
        delete pending.key;
        if (pending.finished) delete pictureState.filowPictureRead;
      }
    }
    if (reading && prefix) {
      turn.question = pictureLead;
      const ready = preparePictureRead(base, turn, system);
      if (!ready) return;
      requestSignal.throwIfAborted();
      reading.key = key;
      logLocalDispatch("picture", ready.options, turn);
      const response = await fetch(`${base}/api/chat`, {
        method: "POST", headers, signal: requestSignal, redirect: "error",
        body: JSON.stringify({ model, stream: false, think: false, keep_alive: "30m",
          options: { ...ready.options, num_predict: 1 }, messages: prefix }),
      });
      if (!response.ok) throw new Error("picture unavailable");
      const done = await response.json();
      if (!done?.done || done.error) throw new Error("picture incomplete");
      logLocalRead("picture", run, done);
      ready.completed(done.prompt_eval_count, done.prompt_eval_cached_count, done.eval_count);
      return;
    }
    turn.followsPicture = match;
    const sizing = await prepareLocalChat(model, base, turn,
      reusable ? system : undefined, headers, requestSignal);
    if (timing && !chosen.at?.server && images.length === 1) {
      readImageTime = startImageTiming(base);
    }
    if (isSmallScreenHelper(model) && !chosen.at?.server && isLoopback(new URL(base).hostname)) {
      kind = shape?.system === LEARN_SYSTEM ? "learn" : shape ? "structured" : targetPrompt ? "target" : "answer";
      logLocalDispatch(kind, sizing, turn);
    }
    if (timing) timing.marks.answerSent = Date.now();
    res = await fetch(`${base}/api/chat`, {
      method: "POST", headers, signal: requestSignal, ...(match ? { redirect: "error" } : {}),
      body: JSON.stringify({
        model,
        stream: true,
        // Qwen3-VL and Gemma think out loud by default: minutes of hidden reasoning and sometimes an empty reply.
        // BUDDY_LOCAL_THINK=1 (developers, for measuring a thinking model): let it think, and give it room to.
        think: process.env.BUDDY_LOCAL_THINK === "1",
        keep_alive: "30m",
        // num_predict: a looping small model once ran 5,800 tokens (45 s); a real answer with a drawing is about 500.
        options: { ...sizing, temperature: shape?.temperature ?? 0.3, num_predict: (shape?.maxTokens ?? 1500) * (process.env.BUDDY_LOCAL_THINK === "1" ? 4 : 1) },
        // A JSON schema the answer must follow (Ollama structured output), when the caller has one.
        ...(shape?.format ? { format: shape.format } : {}),
        messages: match && prefix ? [...prefix, { role: "user", content: question }] : [
          { role: "system", content: system },
          ...history,
          // Gemma reads images placed on the message before the text. Text mode sends no picture at all.
          { role: "user", content: question, images },
          ...(process.env.BUDDY_LOCAL_THINK === "1" ? [] : noThinkPrefill(model)),
        ],
      }),
    });
  } catch (e) {
    if (isOfflineError(e)) throw e;
    if (signal?.aborted) return;
    // the 3-minute limit: Ollama is there but busy (on a small graphics card the larger AI may hold it)
    if (e instanceof Error && e.name === "TimeoutError") throw new Error(OLLAMA_TOO_SLOW, { cause: e });
    // the model the user chose on his own server: that server is the one to check, not this PC
    if (chosen.at?.server) throw new Error(`Your server ${chosen.at.server.name} does not answer. Check that it is on and Ollama runs there, or choose another model for OK Filow in Settings > Advanced.`, { cause: e });
    // The desktop shell reads "is not running" (localai.js OLLAMA_STOPPED) and starts an installed Ollama in the background.
    throw new Error(`Ollama, which runs OK Filow's answers on this PC, is not running. If it is installed, Filow is starting it now: ask again in a minute. If not, install it in Settings > Local models, or set "Answers from" to FreeLLMAPI or Cloud in the OK Filow panel.`, { cause: e });
  } finally { readImageTime?.stop(); }
  if (res.status === 404) throw new Error(`The screen helper for this computer's setup is not downloaded yet. Get it in Settings > Local models with "Download now", or set "Answers from" to FreeLLMAPI or Cloud in the OK Filow panel.`);
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${(await res.text()).slice(0, 300)}`);
  if (!res.body) return;
  let received = false;
  try {
  for await (const line of lines(res.body, timing)) {
    markTiming(timing, "ollamaFirstByte");
    let json: { message?: { content?: string }; error?: string; done?: boolean };
    try {
      json = JSON.parse(line);
    } catch {
      continue;
    }
    if (json.error) throw new Error(`Ollama: ${json.error}`);
    if (json.message?.content) { received = true; yield json.message.content; }
    if (json.done) {
      const done = json as Record<string, unknown>;
      if (kind) logLocalRead(kind, run, done);
      turn.completed?.(done.prompt_eval_count, done.prompt_eval_cached_count, done.eval_count);
      if (timing) {
        takeOllamaDone(timing, done);
        if (readImageTime && timing.ollama.promptEvalMs !== undefined && timing.marks.answerSent !== undefined) {
          Object.assign(timing.ollama, await readImageTime.finish(timing.ollama.promptEvalMs, timing.marks.answerSent));
        }
      }
      return;
    }
  }
  } catch (error) {
    if (!received && !signal?.aborted && error instanceof TypeError) throw new EmptyLocalStream();
    throw error;
  }
}

/** Online: the screenshots go unless the user switched "Look at my screen" off or the call needs none. */
const cloudPictures = (req: BuddyAskRequest, shape?: AskShape) => shape?.pictures ?? req.sees !== false;

function pictureSystem(req: BuddyAskRequest, pictures: boolean) {
  if (req.userInk === true && pictures && req.images.length && !isPhoneQuestionForModel(req.question)) {
    return markedPictureSystem(req.language);
  }
  return buddySystemPrompt(req.screens, req.language ?? "", { pictures, quoted: isPhoneQuestionForModel(req.question) });
}

function onlineQuestion(req: BuddyAskRequest, pictures: boolean, shape?: AskShape) {
  if (shape) return req.question;
  if (req.userInk === true && pictures && req.images.length) return markedPictureQuestion(req.question);
  return withScreenNote(req.question, pictures, req.language);
}

async function* askOpenRouter(req: BuddyAskRequest, signal?: AbortSignal, shape?: AskShape): AsyncGenerator<string> {
  const pictures = cloudPictures(req, shape);
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("No OpenRouter key: add OPENROUTER_API_KEY, or switch the buddy to the local model.");
  const history = trimHistory(req.history ?? []).map((t) => ({ role: t.role, content: t.text }));
  const res = await fetch(openRouterChatUrl(), {
    method: "POST",
    signal,
    headers: openRouterHeaders(apiKey),
    body: JSON.stringify({
      model: shape?.model || BUDDY_CLOUD_MODEL(),
      stream: true,
      temperature: 0.3,
      // 500 cut a photosynthesis drawing off mid-JSON (953 chars); a spoken answer plus a drawing is about 500-900 tokens.
      max_tokens: shape?.maxTokens ?? 1500,
      ...(shape?.format ? { response_format: { type: "json_object" } } : {}),
      // thinking off or minimal, as measured: a model that thinks first speaks later
      ...reasoningFor(shape?.model || BUDDY_CLOUD_MODEL()),
      messages: [
        { role: "system", content: withLocalDate(shape?.system ?? pictureSystem(req, pictures) + memoryBlock(req.memory), new Date()) },
        ...history,
        {
          role: "user",
          content: [{ type: "text", text: onlineQuestion(req, pictures, shape) }, ...(pictures ? req.images : []).map((url) => ({ type: "image_url", image_url: { url } }))],
        },
      ],
      // Only the company the notice named runs the model (lib/openrouter.ts, openRouterProvider).
      ...withProvider([shape?.model || BUDDY_CLOUD_MODEL()]),
    }),
  }).catch(error => {
    if (isOfflineError(error) || signal?.aborted) throw error;
    throw new Error("OpenRouter unavailable");
  });
  if (!res.ok || !res.body) throw new Error(`OpenRouter ${res.status}`);
  for await (const line of lines(res.body)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (data === "[DONE]") return;
    try {
      const json = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }>; error?: { code?: number } };
      if (json.error) throw new Error(`OpenRouter ${Number.isInteger(json.error.code) ? json.error.code : "unavailable"}`);
      const piece = json.choices?.[0]?.delta?.content;
      if (piece) yield piece;
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("OpenRouter")) throw e;
    }
  }
}

/**
 * Through the user's FreeLLMAPI router: the same question, screenshots and conversation as the
 * cloud, to the model or `auto:*` strategy set in Settings. Its failures carry their own reason and
 * next step (lib/freellm.ts); there is never a fallback to another provider.
 */
async function* askFreeLlm(req: BuddyAskRequest, signal?: AbortSignal, shape?: AskShape): AsyncGenerator<string> {
  const history = trimHistory(req.history ?? []).map((t) => ({ role: t.role, content: t.text }));
  const pictures = cloudPictures(req, shape);
  yield* freellmStream({
    temperature: 0.3,
    max_tokens: shape?.maxTokens ?? 1500,
    messages: [
      { role: "system", content: withLocalDate(shape?.system ?? pictureSystem(req, pictures) + memoryBlock(req.memory), new Date()) },
      ...history,
      { role: "user", content: [{ type: "text", text: onlineQuestion(req, pictures, shape) }, ...(pictures ? req.images : []).map((url) => ({ type: "image_url", image_url: { url } }))] },
    ],
  }, signal);
}

/** The cloud was asked for without the user's yes for the recipient in use. Nothing was sent. */
export class ConsentRequiredError extends Error {
  constructor(readonly recipient: Recipient) {
    super(`consent_required: ask:${recipient.id}`);
    this.name = "ConsentRequiredError";
  }
}

/** Who a cloud question goes to right now: OpenRouter, then the maker of BUDDY_CLOUD_MODEL. */
export const buddyCloudRecipient = (): Recipient => askRecipient(BUDDY_CLOUD_MODEL());
/**
 * The online model of a whiteboard lesson: WHITEBOARD_CLOUD_MODEL when set (for a measured run),
 * else the one the user chose among WHITEBOARD_MODELS, else the default. A name that is not on the
 * list is never sent anywhere.
 */
export const WHITEBOARD_CLOUD_MODEL = (chosen?: unknown): string =>
  process.env.WHITEBOARD_CLOUD_MODEL || (isWhiteboardModel(chosen) ? chosen : WHITEBOARD_MODELS[0]);
/** Who receives a whiteboard question online: OpenRouter and the maker of that model (its own yes). */
export const whiteboardCloudRecipient = (chosen?: unknown): Recipient => askRecipient(WHITEBOARD_CLOUD_MODEL(chosen));

/**
 * The only door to a provider. Cloud needs the consent key for the recipient in use; without it this
 * throws before any network call (the panel asks first, this is the second lock).
 */
export function askBuddy(provider: BuddyProviderId, req: BuddyAskRequest, signal?: AbortSignal, helper?: LocalHelper, shape?: AskShape, timing?: ServerTiming | null): AsyncGenerator<string> {
  if (provider !== "local") cancelPictureRead();
  if (provider === "freellm") {
    // offline, no key or an address outside the user's network: refused before the consent check
    requireFreeLlm();
    const recipient = freellmRecipient();
    if (req.consent !== consentKey("ask", recipient)) throw new ConsentRequiredError(recipient);
    return askFreeLlm(req, signal, shape);
  }
  if (provider !== "cloud") return askOllama(req, signal, helper, shape, timing);
  // the yes must be for the maker of the model that is actually called
  const recipient = shape?.model ? askRecipient(shape.model) : buddyCloudRecipient();
  if (req.consent !== consentKey("ask", recipient)) throw new ConsentRequiredError(recipient);
  return askOpenRouter(req, signal, shape);
}
