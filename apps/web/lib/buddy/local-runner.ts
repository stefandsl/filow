import { isSmallScreenHelper } from "./local-target-prompt";
import { isLoopback } from "./media";
import { SCREEN_NOTE } from "./prompt";
import { logLocalDispatch, logLocalRead } from "./timing";

export const LOCAL_CONTEXT = { num_ctx: 8192 };

export type LocalChatTurn = {
  followsPicture?: boolean;
  /** A digest of the system prompt and the history this turn starts with (providers.ts readHistory). */
  readKey?: string;
  run?: string;
  completed?: (prompt: unknown, cached: unknown, generated: unknown) => void;
  question: string;
  history?: { content: string }[];
  imageCount: number;
  screens?: { width: number; height: number }[];
};

// Next can bundle warm-up and chat in different route modules in the same server process.
// Keep the selected batch for the lifetime requested from Ollama, including across panel reopens.
type Prefix = { system: string; until: number; needsRefresh: boolean; tokens?: number; turn?: symbol; contended?: boolean; observed?: number; history?: string; historyEnd?: number };
type Runner = { batch: number; expires: number; reading?: boolean; prefix?: Prefix; /** A picture found no history checkpoint: this runtime ends that read in another way. */ historyMissed?: boolean };
const server = globalThis as typeof globalThis & { filowScreenBatches?: Map<string, Runner> };
const batches = server.filowScreenBatches ??= new Map<string, Runner>();

function batchForTurn({ question, history, imageCount, screens }: LocalChatTurn): number {
  // The unshared tail includes chat framing, the screen note and possibly earlier messages.
  // UTF-8 byte length bounds text tokens. Allow 48 tokens for the fixed English reminder.
  const note = question.includes(SCREEN_NOTE);
  const text = note ? question.replace(SCREEN_NOTE, "") : question;
  let budget = 16 + Buffer.byteLength(text) + (note ? 48 : 0);
  for (const message of history ?? []) budget += 8 + Buffer.byteLength(message.content);
  for (let i = 0; i < imageCount; i++) {
    const screen = screens?.[i];
    if (!screen || !(screen.width > 0 && screen.height > 0)) return 1024;
    // LFM's vision encoder merges 2 x 2 patches of 16 pixels. A 512 x 288 capture uses 144 tokens.
    budget += 8 + Math.ceil(screen.width / 32) * Math.ceil(screen.height / 32);
  }
  return budget < 512 ? 512 : 1024;
}

function runnerFor(base: string, preferred: number): Runner {
  const now = Date.now();
  const previous = batches.get(base);
  const runner = previous && previous.expires > now ? previous : { batch: preferred, expires: 0 };
  runner.expires = now + 30 * 60_000;
  batches.set(base, runner);
  return runner;
}

export function localRunnerOptions(model: string, base: string, preferred = 512, other: { num_ctx?: number } = LOCAL_CONTEXT) {
  return isSmallScreenHelper(model) ? { ...LOCAL_CONTEXT, num_batch: runnerFor(base, preferred).batch } : other;
}

// A completed answer can disprove the conservative UTF-8 estimate. The runner
// retains its system checkpoint when the whole tail fits in the next batch.
// Only the latest matching answer can certify it, including on a retried chat.
function observeTurn(runner: Runner, prefix: Prefix, turn: LocalChatTurn) {
  prefix.needsRefresh = true;
  delete prefix.history;
  delete prefix.historyEnd;
  prefix.observed = (prefix.observed ?? 0) + 1;
  if (prefix.contended) return;
  const id = prefix.turn = Symbol();
  turn.completed = (prompt, cached, generated) => {
    if (runner.prefix !== prefix || prefix.turn !== id) return;
    delete prefix.turn;
    if (!prefix.tokens) return;
    const end = prefix.tokens - 4; // llama.cpp takes its checkpoint four tokens before the end.
    if (typeof prompt === "number" && Number.isSafeInteger(prompt) && prompt >= prefix.tokens
      && typeof cached === "number" && Number.isSafeInteger(cached) && cached >= end && cached <= prompt
      && typeof generated === "number" && Number.isSafeInteger(generated) && generated >= 0
      && prompt + generated - end < runner.batch) prefix.needsRefresh = false;
  };
}

/**
 * A picture read ahead of its question (providers.ts readPicture): only on a runner that holds this system
 * prefix, with the batch it has. It reads no system prompt, and the bookkeeping changes only when it
 * completes: an aborted or failed one never lost the system checkpoint.
 */
export function preparePictureRead(base: string, turn: LocalChatTurn, fixedSystem: string) {
  const now = Date.now();
  const runner = batches.get(base);
  const prefix = runner?.prefix;
  if (!runner || !prefix || runner.expires <= now || prefix.system !== fixedSystem || prefix.until <= now) return;
  // A history read that this picture starts with leaves its own checkpoint, whatever the batch class.
  const follows = !!turn.readKey && prefix.history === turn.readKey;
  if (!follows && (runner.reading || (prefix.needsRefresh && batchForTurn(turn) !== runner.batch))) return;
  const read = readAhead(runner, prefix, turn);
  const end = follows ? prefix.historyEnd : undefined;
  return { ...read, completed(...counts: [prompt: unknown, cached: unknown, generated: unknown]) {
    if (end !== undefined && !(Number(counts[1] ?? 0) >= end)) runner.historyMissed = true;
    read.completed(...counts);
  } };
}

function readAhead(runner: Runner, prefix: Prefix, turn: LocalChatTurn) {
  const { observed } = prefix;
  return {
    options: { ...LOCAL_CONTEXT, num_batch: runner.batch },
    completed(...counts: [prompt: unknown, cached: unknown, generated: unknown]) {
      // An answer that followed is the latest turn and speaks for the runner.
      if (runner.prefix !== prefix || prefix.observed !== observed) return;
      if (prefix.turn) {
        prefix.contended = true;
        delete prefix.turn;
      }
      const end = Date.now();
      runner.expires = end + 30 * 60_000;
      prefix.until = end + 25 * 60_000;
      observeTurn(runner, prefix, turn);
      turn.completed?.(...counts);
    },
  };
}

/**
 * The conversation read between two questions (providers.ts readHistory): on the runner the last answer
 * left, with its batch. The model is idle, so a system checkpoint that is gone or uncertain is read first.
 */
export async function prepareHistoryRead(model: string, base: string, turn: LocalChatTurn & { readKey: string }, fixedSystem: string,
  headers: HeadersInit, signal: AbortSignal) {
  const runner: Runner | undefined = batches.get(base);
  const now = Date.now();
  if (!runner || runner.expires <= now || runner.reading) return;
  const held = runner.prefix;
  if (!held || held.system !== fixedSystem || held.until <= now || held.needsRefresh) {
    delete runner.prefix;
    const reading = prepareLocalChat(model, base, undefined, fixedSystem, headers, signal);
    const fresh = runner.prefix as Prefix | undefined;
    if (fresh && !runner.historyMissed) fresh.history = turn.readKey;
    await reading;
    if (!fresh || runner.prefix !== fresh) return;
    if (signal.aborted) {
      delete runner.prefix;
      return;
    }
  }
  if (runner.historyMissed || signal.aborted) return;
  const prefix = runner.prefix!;
  delete prefix.historyEnd;
  // Set before sending, so that a question that comes meanwhile queues behind this read.
  prefix.history = turn.readKey;
  const read = readAhead(runner, prefix, turn);
  const drop = () => { if (prefix.history === turn.readKey) delete prefix.history; };
  return {
    options: read.options,
    completed(...counts: [prompt: unknown, cached: unknown, generated: unknown]) {
      if (prefix.history !== turn.readKey) return; // an answer followed and speaks for the runner
      read.completed(...counts);
      prefix.history = turn.readKey;
      const [prompt, cached] = counts;
      // A runtime that leaves the cached count out says nothing about a miss.
      prefix.historyEnd = typeof prompt === "number" && typeof cached === "number" ? prompt - 4 : undefined;
    },
    /** A picture queued behind this read: it speaks for the runner when it completes. */
    followed() { if (prefix.history === turn.readKey) prefix.needsRefresh = true; },
    drop,
  };
}

// A system-only request leaves a checkpoint shared by questions of either size. Keep the
// loaded batch on class changes. An ineligible chat invalidates the checkpoint without
// retaining its prompt (which can contain personal facts or a caller's instructions).
export async function prepareLocalChat(model: string, base: string, turn: LocalChatTurn | undefined, fixedSystem: string | undefined,
  headers: HeadersInit, signal: AbortSignal, otherOptions: { num_ctx?: number } = LOCAL_CONTEXT) {
  const preferred = turn && isSmallScreenHelper(model) ? batchForTurn(turn) : 512;
  const options = localRunnerOptions(model, base, preferred, otherOptions);
  if (!isSmallScreenHelper(model)) return options;
  const runner = batches.get(base)!;
  if (!fixedSystem || !isLoopback(new URL(base).hostname)) {
    delete runner.prefix;
    return options;
  }
  if (runner.prefix?.turn || (runner.reading && runner.prefix)) {
    runner.prefix.contended = true;
    delete runner.prefix.turn;
  }
  if (runner.reading) {
    if (turn && runner.prefix) {
      // This turn is the latest on the runner and is not observed: no history is counted on after it.
      if (runner.prefix.system === fixedSystem) {
        runner.prefix.needsRefresh = true;
        delete runner.prefix.history;
      } else delete runner.prefix;
    }
    return options;
  }
  const now = Date.now();
  // After a mismatched turn the tail can displace the shared checkpoint. Refresh it
  // before another mismatched turn, but reuse an unused panel warm-up for the first.
  if (runner.prefix?.system === fixedSystem && runner.prefix.until > now
    && (!turn || turn.followsPicture || (turn.readKey && turn.readKey === runner.prefix.history) || preferred === runner.batch || !runner.prefix.needsRefresh)) {
    if (turn) observeTurn(runner, runner.prefix, turn);
    runner.prefix.until = now + 25 * 60_000;
    return options;
  }
  // Publish before sending so overlapping questions send only their own chat.
  const prefix: Prefix = runner.prefix = { system: fixedSystem, until: now + 25 * 60_000, needsRefresh: !!turn };
  if (turn) observeTurn(runner, prefix, turn);
  runner.reading = true;
  try {
    logLocalDispatch("prefix", options, undefined, turn?.run);
    const response = await fetch(`${base}/api/chat`, {
      method: "POST", headers, signal, redirect: "error",
      body: JSON.stringify({
        model, stream: false, think: false, keep_alive: "30m",
        options: { ...options, num_predict: 1 },
        messages: [{ role: "system", content: fixedSystem }],
      }),
    });
    if (!response.ok) throw new Error(String(response.status));
    const done = await response.json();
    logLocalRead("prefix", turn?.run, done);
    if (Number.isSafeInteger(done?.prompt_eval_count) && done.prompt_eval_count > 4) {
      prefix.tokens = done.prompt_eval_count;
    }
  } catch {
    if (runner.prefix === prefix) delete runner.prefix;
  } finally {
    runner.reading = false;
  }
  return options;
}
