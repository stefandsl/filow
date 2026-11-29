import { withLocalDate } from "../../../desktop/prompt-date";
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
import { gpuInfo, machineInfo, type GpuInfo } from "@/lib/sysinfo";
import { buddySystemPrompt, trimHistory, withScreenNote, type BuddyScreen, type BuddyTurn } from "./prompt";
import { wantsDrawing } from "./visuals";
import { drawModelFor, type DrawTask } from "./drawModels";
import { isPointOnly } from "./pointer";
import { pinHelper, type PinOptions } from "@/lib/modelRoles/helper";
import { mark as markTiming, takeOllamaDone, logAppBuiltWords, type ServerTiming } from "./timing";
import type { Place } from "@/lib/modelRoles/resolve";
import { t } from "@filow/core";
import { answerLang } from "./lang";
import { parseBuddyAnswer } from "./prompt";
import { checkRuntime } from "../../../desktop/ollama-runtime";
import { LOCAL_MODELS } from "@/lib/localModels";
import { isSmallScreenHelper, localTargetPrompt } from "./local-target-prompt";
import { memoryBlock } from "./memory";

export type BuddyProviderId = "local" | "cloud" | "freellm";

export type BuddyAskRequest = {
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

async function installedModels(): Promise<string[]> {
  try {
    const res = await fetch(`${OLLAMA_URL()}/api/tags`, { signal: AbortSignal.timeout(3000) });
    const json = (await res.json()) as { models?: Array<{ name: string }> };
    return (json.models ?? []).map((m) => m.name);
  } catch {
    return [];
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
export async function resolveLocalHelper(preference: unknown, question: string, sees?: boolean, task: PinOptions["task"] = "okfilowAnswers", pins = true): Promise<LocalHelper> {
  const see = typeof sees === "boolean" ? sees : undefined;
  if (process.env.BUDDY_LOCAL_MODEL) return localHelper(await serverSetup(preference, []), [], question, undefined, see);
  const installed = await installedModels();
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
  return pinHelper(auto, { task, pointOnly: isPointOnly(question), setupPointer: setup.choices.screenHelper.pointer ?? null, sees: see });
}

/**
 * Below this much graphics memory the local decision model fills the card on its own: Clef Flash is
 * 14.4 GB, 5.2 GB of it on an 8 GB RTX 3070 (7.1 of 8 GB used, measured). Loading OK Filow's helpers
 * ahead of a question (Gemma 4 E4B about 4.8 GB, lfm3-vl 1.5 GB) then pushes it out, and the next
 * take starts with "Reloading the local model" (G:/FILOW/tmp/evict2-ollama, 2026-11-13).
 */
export const WARM_MIN_VRAM_GB = 12;

// Runner allocation must match between weight-only warm-up and real questions.
// Keep thread/GPU settings inherited from the user's model on both paths.
export const LOCAL_CONTEXT = { num_ctx: 8192 };

/**
 * Tokens the small screen helper reads in one batch. It runs on llama-server, which cannot roll this
 * model's memory back to any token (sliding-window attention): for a new question it restores a
 * checkpoint made about one batch before the end of the last prompt, and reads everything after it
 * again. At the default batch (1024 in the server log) that was about 1000 tokens per question, 660 of
 * them the unchanged system prompt.
 * X-19-1, 29/11/2026, Ollama 0.40.19, 2 cores, no graphics card, the same 10 questions, prompt read
 * per question (median): 13.4 s at the default, 7.7 s at 512, 4.9 s at 256. A question longer than one
 * batch leaves no checkpoint before it, and then the whole prompt is read again: 22 s at 128, and at
 * 256 with a long question. A question with its screenshot, screen hint and note measured about 350
 * tokens, so 512 and not 256. In the app on the same PC, the same 10 spoken questions: prompt read
 * 17.3 s before and 10.2 s after, first spoken word 23.0 s before and 15.7 s after, same answers.
 */
export const SMALL_HELPER_BATCH = 512;

/** Ollama options that size the runner: the same for the warm-up of a model and for every question to it, or Ollama loads the model again. */
export function localContext(model: string): { num_ctx: number; num_batch?: number } {
  return isSmallScreenHelper(model) ? { ...LOCAL_CONTEXT, num_batch: SMALL_HELPER_BATCH } : LOCAL_CONTEXT;
}

/** The system prompt each small-helper runner read last, and when (the runner is kept 30 minutes). */
const systemRead = new Map<string, { system: string; at: number }>();
const RUNNER_KEPT_MS = 25 * 60_000;
const runnerKey = (at: Place | undefined, model: string) => `${at?.base ?? OLLAMA_URL()} ${model}`;

/** A question that is not read ahead (its system prompt is its own) still changes what the runner holds. */
function noteSystem(at: Place | undefined, model: string, system: string): void {
  systemRead.set(runnerKey(at, model), { system, at: Date.now() });
}

/** Another feature asked this model something with its own prompt (the whiteboard): the next question reads its prompt ahead again. */
export function forgetSystemAhead(at: { base: string } | undefined, model: string): void {
  systemRead.delete(`${at?.base ?? OLLAMA_URL()} ${model.replace(/:latest$/, "")}`);
  systemRead.delete(`${at?.base ?? OLLAMA_URL()} ${model.replace(/:latest$/, "")}:latest`);
}

/**
 * X-19-1: has the small helper read a system prompt alone, before a question that uses it.
 * Its engine can only go back to a saved point, and it saves one at the end of each request. A request
 * that is only the system prompt leaves that point where every later question with the same system
 * prompt starts to differ, so they read the question and the picture, not the prompt again. Measured on
 * a 2-core PC (lfm3-vl, 10 screen questions): prompt read 7.7 -> 4.4 s per question, and 22 -> 4.4 s for
 * the first one after the warm-up. The saved point holds only for the same text: a different system
 * prompt is read ahead again, which costs what the question would have spent reading it.
 * Its failure is not the answer's: the question then reads the prompt itself, as before.
 */
async function readSystemAhead(at: Place | undefined, model: string, system: string, signal: AbortSignal = AbortSignal.timeout(180_000)): Promise<void> {
  const key = runnerKey(at, model);
  const last = systemRead.get(key);
  const fresh = last?.system === system && Date.now() - last.at < RUNNER_KEPT_MS;
  // set before the request: a question that arrives meanwhile waits in Ollama's queue, it does not ask twice
  systemRead.set(key, { system, at: Date.now() });
  if (fresh) return;
  try {
    const res = await fetch(`${at?.base ?? OLLAMA_URL()}/api/chat`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", ...at?.headers },
      body: JSON.stringify({ model, stream: false, think: false, keep_alive: "30m", options: { ...localContext(model), num_predict: 1 }, messages: [{ role: "system", content: system }] }),
    });
    if (!res.ok) throw new Error(String(res.status));
    await res.arrayBuffer();
  } catch {
    if (systemRead.get(key)?.system === system) systemRead.delete(key);
  }
}

/**
 * Whether loading OK Filow's helpers on this PC now would push the decision model out of the
 * graphics card: a card with its own memory under WARM_MIN_VRAM_GB, and the decision model installed
 * here (a take can run on it) rather than on the user's own server.
 */
export function warmEvictsDecision(gpu: Pick<GpuInfo, "kind" | "vramTotalGb">, decision: { model: string | null; server: Place["server"] }, installed: string[]): boolean {
  if (gpu.kind !== "discrete" || gpu.vramTotalGb == null || gpu.vramTotalGb >= WARM_MIN_VRAM_GB) return false;
  if (decision.server || !decision.model) return false;
  const want = decision.model.replace(/:latest$/, "");
  return installed.some((n) => n.replace(/:latest$/, "") === want);
}

/**
 * Loads the setup's screen helper and keeps it loaded for 30 minutes (empty prompt: Ollama only loads).
 * On a small graphics card that the decision model needs whole (warmEvictsDecision), the models on
 * this PC are not loaded ahead: the first question loads its own, and the take keeps its model.
 * The small helper then reads the system prompt the first question is expected to have (readSystemAhead):
 * one screen with the mouse on it, the language and the screen choice the panel names. No image and no
 * user text. A different first question reads its own prompt ahead, at the cost it had before.
 */
export async function warmLocalModel(preference?: unknown, expect: { language?: string; sees?: boolean } = {}): Promise<{ model: string | null; ok: boolean; skipped?: "decision-model" }> {
  let model: string;
  let pictures: boolean;
  let pointer: string | undefined;
  let at: Place | undefined;
  let pointerAt: Place | undefined;
  try {
    ({ model, pictures, pointer, at, pointerAt } = await resolveLocalHelper(preference, "", expect.sees));
  } catch {
    return { model: null, ok: false };
  }
  // Only a model on this PC shares its graphics card; one on the user's own server is still loaded ahead.
  const here = (p?: Place) => !p?.server;
  let keepCard = false;
  if (here(at) || (pointer && here(pointerAt))) {
    const [gpu, decision, installed] = await Promise.all([gpuInfo(), clefTarget(), installedModels()]);
    keepCard = warmEvictsDecision(gpu, decision, installed);
  }
  // The small model that places the points is loaded too, so the first point does not wait for it. Its failure is not the answer's.
  if (pointer && !(keepCard && here(pointerAt))) void fetch(`${pointerAt?.base ?? OLLAMA_URL()}/api/generate`, { method: "POST", signal: AbortSignal.timeout(180_000), headers: { "Content-Type": "application/json", ...pointerAt?.headers }, body: JSON.stringify({ model: pointer, keep_alive: "30m", options: localContext(pointer) }) }).catch(() => null);
  if (keepCard && here(at)) return { model, ok: false, skipped: "decision-model" };
  try {
    const res = await fetch(`${at?.base ?? OLLAMA_URL()}/api/generate`, {
      method: "POST",
      signal: AbortSignal.timeout(180_000),
      headers: { "Content-Type": "application/json", ...at?.headers },
      body: JSON.stringify({ model, keep_alive: "30m", options: localContext(model) }),
    });
    if (res.ok && isSmallScreenHelper(model)) await readSystemAhead(at, model, withLocalDate(buddySystemPrompt([{ index: 1, width: 0, height: 0, cursor: true }], expect.language ?? "", { pictures }), new Date()));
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
async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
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

async function* askOllamaOnce(req: BuddyAskRequest, signal?: AbortSignal, helper?: LocalHelper, shape?: AskShape, timing?: ServerTiming | null, requestDate = new Date()): AsyncGenerator<string> {
  const chosen = helper ?? (await resolveLocalHelper(req.setup, req.question, req.sees));
  const model = chosen.model;
  const pictures = shape?.pictures ?? chosen.pictures;
  const targetPrompt = !shape && !isPointOnly(req.question) && !isPhoneQuestionForModel(req.question)
    ? localTargetPrompt(req, model, pictures) : null;
  const history = trimHistory(req.history ?? []).map((t) => ({ role: t.role, content: t.text }));
  const memory = memoryBlock(req.memory);
  // X-19-1: the small helper gets what the user asked to remember with the question, not in the system prompt.
  // The system prompt then stays the same text for every question, so it is read once (readSystemAhead). A blind
  // judge also scored the answers higher that way (16 answers per layout, correctness 4.56 against 3.38 of 5),
  // and the prompt read fell from 7.7 to 4.9 s on a 2-core PC. Measured for this model and the full prompt only.
  const memoryWithQuestion = !!memory && isSmallScreenHelper(model) && !shape && !targetPrompt;
  const system = withLocalDate(shape?.system ?? (targetPrompt?.system ?? buddySystemPrompt(req.screens, req.language ?? "", { pictures, quoted: isPhoneQuestionForModel(req.question) })) + (memoryWithQuestion ? "" : memory), requestDate);
  // A hung Ollama must not leave OK Filow "thinking" forever; 3 min covers a cold load on a CPU. One limit for the read-ahead and the question.
  const limit = signal ? AbortSignal.any([signal, AbortSignal.timeout(180_000)]) : AbortSignal.timeout(180_000);
  if (isSmallScreenHelper(model)) {
    // A caller's own prompt is used once, and the known-target prompt is short: neither is read ahead.
    if (shape || targetPrompt) noteSystem(chosen.at, model, system);
    else await readSystemAhead(chosen.at, model, system, limit);
  }
  let res: Response;
  try {
    markTiming(timing, "ollamaSent");
    res = await fetch(`${chosen.at?.base ?? OLLAMA_URL()}/api/chat`, {
      method: "POST",
      signal: limit,
      headers: { "Content-Type": "application/json", ...chosen.at?.headers },
      body: JSON.stringify({
        model,
        stream: true,
        // Qwen3-VL and Gemma think out loud by default: minutes of hidden reasoning and sometimes an empty reply.
        // BUDDY_LOCAL_THINK=1 (developers, for measuring a thinking model): let it think, and give it room to.
        think: process.env.BUDDY_LOCAL_THINK === "1",
        keep_alive: "30m",
        // num_predict: a looping small model once ran 5,800 tokens (45 s); a real answer with a drawing is about 500.
        options: { ...localContext(model), temperature: shape?.temperature ?? 0.3, num_predict: (shape?.maxTokens ?? 1500) * (process.env.BUDDY_LOCAL_THINK === "1" ? 4 : 1) },
        // A JSON schema the answer must follow (Ollama structured output), when the caller has one.
        ...(shape?.format ? { format: shape.format } : {}),
        messages: [
          { role: "system", content: system },
          ...history,
          // Gemma reads images placed on the message before the text. Text mode sends no picture at all.
          { role: "user", content: shape ? req.question : (memoryWithQuestion ? `${memory.trimStart()}\n\n` : "") + (targetPrompt?.question ?? withScreenNote(req.question, pictures, req.language)), images: pictures ? req.images.map(base64Of) : [] },
          ...(process.env.BUDDY_LOCAL_THINK === "1" ? [] : noThinkPrefill(model)),
        ],
      }),
    });
  } catch (e) {
    if (signal?.aborted) return;
    // the 3-minute limit: Ollama is there but busy (on a small graphics card the larger AI may hold it)
    if (e instanceof Error && e.name === "TimeoutError") throw new Error(OLLAMA_TOO_SLOW, { cause: e });
    // the model the user chose on his own server: that server is the one to check, not this PC
    if (chosen.at?.server) throw new Error(`Your server ${chosen.at.server.name} does not answer. Check that it is on and Ollama runs there, or choose another model for OK Filow in Settings > Advanced.`, { cause: e });
    // The desktop shell reads "is not running" (localai.js OLLAMA_STOPPED) and starts an installed Ollama in the background.
    throw new Error(`Ollama, which runs OK Filow's answers on this PC, is not running. If it is installed, Filow is starting it now: ask again in a minute. If not, install it in Settings > Local models, or set "Answers from" to FreeLLMAPI or Cloud in the OK Filow panel.`, { cause: e });
  }
  if (res.status === 404) throw new Error(`The screen helper for this computer's setup is not downloaded yet. Get it in Settings > Local models with "Download now", or set "Answers from" to FreeLLMAPI or Cloud in the OK Filow panel.`);
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${(await res.text()).slice(0, 300)}`);
  if (!res.body) return;
  let received = false;
  try {
  for await (const line of lines(res.body)) {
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
      takeOllamaDone(timing, json as Record<string, unknown>);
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
        { role: "system", content: withLocalDate(shape?.system ?? buddySystemPrompt(req.screens, req.language ?? "", { pictures, quoted: isPhoneQuestionForModel(req.question) }) + memoryBlock(req.memory), new Date()) },
        ...history,
        {
          role: "user",
          content: [{ type: "text", text: shape ? req.question : withScreenNote(req.question, pictures, req.language) }, ...(pictures ? req.images : []).map((url) => ({ type: "image_url", image_url: { url } }))],
        },
      ],
      // Only the company the notice named runs the model (lib/openrouter.ts, openRouterProvider).
      ...withProvider([shape?.model || BUDDY_CLOUD_MODEL()]),
    }),
  }).catch(error => {
    if (signal?.aborted) throw error;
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
      { role: "system", content: withLocalDate(shape?.system ?? buddySystemPrompt(req.screens, req.language ?? "", { pictures, quoted: isPhoneQuestionForModel(req.question) }) + memoryBlock(req.memory), new Date()) },
      ...history,
      { role: "user", content: [{ type: "text", text: shape ? req.question : withScreenNote(req.question, pictures, req.language) }, ...(pictures ? req.images : []).map((url) => ({ type: "image_url", image_url: { url } }))] },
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
