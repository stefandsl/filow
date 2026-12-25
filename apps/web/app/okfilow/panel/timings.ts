import { okFilowBridge, type FirstPieceTiming } from "@/lib/buddy/bridge";
import { rememberSpeed, speedRecord } from "@/lib/buddy/speed";

/**
 * The speed baseline's marks of one answer (docs/perf/LATENCY-2026-11.md): wall times (Date.now(), ms)
 * handed to the desktop shell once, at the answer's end, alongside the first speech piece details
 * (apps/desktop/okfilow-timings.js). `ended`: the end is claimed (a Stop sends a moment later).
 */
export type AnswerTiming = { run: number | "-"; kind: "voice" | "typed"; marks: Record<string, number>; voiceSkip?: string; firstPiece?: FirstPieceTiming; ended: string | null };
/** Live signals for the speed baseline's harness (tools/eval/latency.mjs): numbers or fixed words only. */
export const perfSignal = (name: "okfMicOpenAt" | "okfRun" | "okfFetchAt" | "okfVoiceAt" | "okfEnd", value?: string | number) => {
  if (typeof document === "undefined") return;
  if (value === undefined) delete document.documentElement.dataset[name];
  else document.documentElement.dataset[name] = String(value);
};
/** Hands the marks to the shell, once per answer (the first end wins), and keeps the answer's speed for the panel's bars. */
export function sendTimings(tm: AnswerTiming | null, end: string, bridge = okFilowBridge()) {
  if (!tm || tm.ended) return;
  tm.ended = end;
  bridge?.timings?.({ run: tm.run, kind: tm.kind, end, marks: tm.marks, ...(tm.firstPiece && { firstPiece: tm.firstPiece }),
    ...(tm.marks.voice === undefined && { voiceSkip: tm.voiceSkip ?? (tm.marks.sentence === undefined ? "noSentence" : "noStart") }),
  });
  perfSignal("okfEnd", end);
  const speed = speedRecord(tm, end);
  if (speed) rememberSpeed(speed);
}
/** The first time of a mark wins; nothing is marked once the answer has ended. */
export function markTime(tm: AnswerTiming | null, name: string, at = Date.now()) {
  if (tm && !tm.ended && tm.marks[name] === undefined) tm.marks[name] = at;
}

export function markSentence(tm: AnswerTiming, voiced: boolean, phone: boolean) {
  markTime(tm, "sentence");
  if (!voiced) tm.voiceSkip = phone ? "phone" : "typedVoiceOff";
}

export function markVoiceSkipped(tm: AnswerTiming | null, id: number, reason: string) {
  if (tm?.run === id && !tm.ended) tm.voiceSkip = reason;
}
