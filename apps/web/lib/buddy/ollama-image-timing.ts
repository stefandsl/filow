import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";

type Observations = { slot?: number; encode?: number; decode?: number };
const LIMIT = 65536;
const INTERVAL_MS = 40;

// Match Ollama's rounded prompt time and task ID before attributing any log data.
export function imageBatchWork(log: string, promptMs: number) {
  const starts = [...log.matchAll(/^slot launch_slot_: id\s+(\d+) \| task (\d+) \| processing task,/gm)];
  if (starts.length !== 1) return;
  const [, slot, task] = starts[0];
  const records = log.slice(starts[0].index).split(/\r?\n/);
  if (records.some(line => {
    const id = line.match(/^slot [^:]*: id\s+(\d+) \| task (\d+) \|/);
    return id && (id[1] !== slot || id[2] !== task);
  })) return;
  const times = records.filter(line => line.startsWith("slot print_timing:") && line.includes("prompt eval time ="));
  if (times.length !== 1) return;
  const time = times[0].match(/^slot print_timing: id\s+(\d+) \| task (\d+) \| prompt eval time =\s*([\d.]+) ms(?:\s*\/\s*(\d+) tokens?\b)?/);
  if (!time || slot !== time[1] || task !== time[2] || !(Math.abs(Number(time[3]) - promptMs) <= 0.01)) return;
  const encodes = records.filter(line => line.startsWith("slot encode_mtmd_:"));
  const encoding = encodes[0]?.match(/^slot encode_mtmd_: id\s+(\d+) \| task (\d+) \| encoding mtmd batch /);
  if (encodes.length !== 1 || encoding?.[1] !== slot || encoding[2] !== task) return;
  const batches = records.filter(line => line.startsWith("image decoded (batch "));
  if (batches.length !== 1) return;
  const batch = batches[0].match(/^image decoded \(batch 1\/1\) in (\d+) ms$/);
  if (!batch || Number(batch[1]) > promptMs) return;
  const decodes = records.filter(line => line.startsWith("decoding image batch "));
  const image = decodes.length === 1 && decodes[0].match(/^decoding image batch 1\/1, n_tokens_batch = (\d+)\b/);
  return {
    imageBatchMs: Number(batch[1]),
    imageTokens: image ? Number(image[1]) : undefined,
    runnerEvalTokens: time[4] === undefined ? undefined : Number(time[4]),
  };
}

// Slot launch and image encoding have no timestamps in the Windows llama.cpp
// log. Sample its new bytes only until headers arrive; validate the task at done.
export function startImageTiming(base: string) {
  if (typeof (globalThis as { __filowPerfLog?: unknown }).__filowPerfLog !== "function"
    || process.platform !== "win32" || !process.env.LOCALAPPDATA
    || !/^http:\/\/(localhost|127\.0\.0\.1):11434\/?$/.test(base)) return;
  const file = path.join(process.env.LOCALAPPDATA, "Ollama", "server.log");
  let fd: number;
  try { fd = openSync(file, "r"); } catch { return; }
  let start;
  try { start = fstatSync(fd); } catch { closeSync(fd); return; }
  const { ino, size } = start;
  let offset = size;
  let partial = "";
  const seen: Observations = {};
  const timer = setInterval(() => {
    try {
      const end = fstatSync(fd).size;
      if (end === offset) return;
      if (end < offset || end - size > LIMIT) { clearInterval(timer); return; }
      const buffer = Buffer.alloc(end - offset);
      const count = readSync(fd, buffer, 0, buffer.length, offset);
      offset += count;
      const lines = (partial + buffer.toString("utf8", 0, count)).split("\n");
      partial = lines.pop()!;
      const now = Date.now();
      for (const line of lines) {
        if (line.startsWith("slot launch_slot_:") && line.includes("processing task,")) seen.slot = now;
        if (seen.slot !== undefined && line.startsWith("slot encode_mtmd_:") && line.includes("encoding mtmd batch")) seen.encode = now;
        if (seen.encode !== undefined && line.startsWith("decoding image batch 1/1,")) seen.decode = now;
      }
      if (seen.decode !== undefined) clearInterval(timer);
    } catch { clearInterval(timer); }
  }, INTERVAL_MS);
  timer.unref();
  return {
    stop() { clearInterval(timer); closeSync(fd); },
    async finish(promptMs: number, sent: number) {
      const handle = await open(file, "r").catch(() => null);
      if (!handle) return;
      try {
        const end = await handle.stat();
        const length = end.size - size;
        if (ino !== end.ino || length <= 0 || length > LIMIT) return;
        const buffer = Buffer.alloc(length);
        const { bytesRead } = await handle.read(buffer, 0, length, size);
        if (bytesRead !== length) return;
        const batch = imageBatchWork(buffer.toString(), promptMs);
        if (!batch) return;
        return {
          ...batch,
          slotObservedMs: seen.slot !== undefined && seen.slot >= sent ? seen.slot - sent : undefined,
          imageEncodeEstMs: seen.decode !== undefined && seen.encode !== undefined && seen.decode > seen.encode
            ? seen.decode - seen.encode : undefined,
        };
      } catch { /* Runner diagnostics are optional. */ }
      finally { await handle.close().catch(() => {}); }
    },
  };
}
