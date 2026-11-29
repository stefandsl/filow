import { isSmallScreenHelper } from "./local-target-prompt";
import { isLoopback } from "./media";
import { SCREEN_NOTE } from "./prompt";

export const LOCAL_CONTEXT = { num_ctx: 8192 };

type Turn = {
  question: string;
  history?: { content: string }[];
  imageCount: number;
  screens?: { width: number; height: number }[];
};

// Next can bundle warm-up and chat in different route modules in the same server process.
// Keep the selected batch for the lifetime requested from Ollama, including across panel reopens.
type Runner = { batch: number; expires: number; reading?: boolean; prefix?: { system: string; until: number; used: boolean } };
const server = globalThis as typeof globalThis & { filowScreenBatches?: Map<string, Runner> };
const batches = server.filowScreenBatches ??= new Map<string, Runner>();

function batchForTurn({ question, history, imageCount, screens }: Turn): number {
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

// A system-only request leaves a checkpoint shared by questions of either size. Keep the
// loaded batch on class changes. An ineligible chat invalidates the checkpoint without
// retaining its prompt (which can contain personal facts or a caller's instructions).
export async function prepareLocalChat(model: string, base: string, turn: Turn | undefined, fixedSystem: string | undefined,
  headers: HeadersInit, signal: AbortSignal, otherOptions: { num_ctx?: number } = LOCAL_CONTEXT) {
  const preferred = turn && isSmallScreenHelper(model) ? batchForTurn(turn) : 512;
  const options = localRunnerOptions(model, base, preferred, otherOptions);
  if (!isSmallScreenHelper(model)) return options;
  const runner = batches.get(base)!;
  if (!fixedSystem || !isLoopback(new URL(base).hostname)) {
    delete runner.prefix;
    return options;
  }
  if (runner.reading) {
    if (turn && runner.prefix) {
      if (runner.prefix.system === fixedSystem) runner.prefix.used = true;
      else delete runner.prefix;
    }
    return options;
  }
  const now = Date.now();
  // After a mismatched turn the tail can displace the shared checkpoint. Refresh it
  // before another mismatched turn, but reuse an unused panel warm-up for the first.
  if (runner.prefix?.system === fixedSystem && runner.prefix.until > now
    && (!turn || preferred === runner.batch || !runner.prefix.used)) {
    if (turn) runner.prefix.used = true;
    runner.prefix.until = now + 25 * 60_000;
    return options;
  }
  // Publish before sending so overlapping questions send only their own chat.
  const prefix = runner.prefix = { system: fixedSystem, until: now + 25 * 60_000, used: !!turn };
  runner.reading = true;
  try {
    const response = await fetch(`${base}/api/chat`, {
      method: "POST", headers, signal, redirect: "error",
      body: JSON.stringify({
        model, stream: false, think: false, keep_alive: "30m",
        options: { ...options, num_predict: 1 },
        messages: [{ role: "system", content: fixedSystem }],
      }),
    });
    if (!response.ok) throw new Error(String(response.status));
    await response.arrayBuffer();
  } catch {
    if (runner.prefix === prefix) delete runner.prefix;
  } finally {
    runner.reading = false;
  }
  return options;
}
