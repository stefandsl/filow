import { isSmallScreenHelper } from "./local-target-prompt";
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
type Runner = { batch: number; expires: number };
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

function runnerBatch(base: string, preferred: number) {
  const now = Date.now();
  const previous = batches.get(base);
  const batch = previous && previous.expires > now ? previous.batch : preferred;
  batches.set(base, { batch, expires: now + 30 * 60_000 });
  return { ...LOCAL_CONTEXT, num_batch: batch };
}

export function localRunnerOptions(model: string, base: string) {
  return isSmallScreenHelper(model) ? runnerBatch(base, 512) : LOCAL_CONTEXT;
}

export async function prepareLocalChat(model: string, base: string, turn: Turn, system: string,
  headers: HeadersInit, signal: AbortSignal, otherOptions: { num_ctx?: number } = LOCAL_CONTEXT) {
  if (!isSmallScreenHelper(model)) return otherOptions;
  const preferred = batchForTurn(turn);
  const options = runnerBatch(base, preferred);
  if (options.num_batch !== preferred) {
    // A batch change unloads the runner and discards all checkpoints. A system-only chat leaves a
    // checkpoint just inside the shared prefix. The following chat can reuse it even for a long
    // tail. An empty user message moves that checkpoint past the prefix shared with a screenshot.
    const prefix = await fetch(`${base}/api/chat`, {
      method: "POST", headers, signal,
      body: JSON.stringify({
        model, stream: false, think: false, keep_alive: "30m",
        options: { ...options, num_predict: 1 },
        messages: [{ role: "system", content: system }],
      }),
    });
    await prefix.arrayBuffer();
  }
  return options;
}
