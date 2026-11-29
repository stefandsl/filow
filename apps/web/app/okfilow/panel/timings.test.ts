import { expect, it, vi } from "vitest";
import type { OkFilowBridge } from "@/lib/buddy/bridge";
import { markSentence, markVoiceSkipped, sendTimings, type AnswerTiming } from "./timings";

it.each([
  { sentence: true, voiced: false, phone: true, reason: "phone" },
  { sentence: true, voiced: false, phone: false, reason: "typedVoiceOff" },
  { sentence: false, voiced: true, phone: false, reason: "noSentence" },
  { sentence: true, voiced: true, phone: false, reason: "noStart" },
])("sends $reason to the desktop", ({ sentence, voiced, phone, reason }) => {
  const timings = vi.fn();
  const tm: AnswerTiming = { run: 7, kind: "typed", marks: {}, ended: null };
  if (sentence) markSentence(tm, voiced, phone);
  sendTimings(tm, "done", { timings } as unknown as OkFilowBridge);
  expect(timings.mock.calls[0][0].voiceSkip).toBe(reason);
});

it("omits the skip field when the voice started", () => {
  const timings = vi.fn();
  sendTimings({ run: 1, kind: "voice", ended: null, marks: { voice: 10 }, voiceSkip: "speechError" },
    "done", { timings } as unknown as OkFilowBridge);
  expect(timings.mock.calls[0][0]).not.toHaveProperty("voiceSkip");
});

it.each(["voiceOff", "systemUnavailable", "consentDismissed", "speechError", "noMatchingVoice"])(
  "forwards the speaker's %s reason for the current turn", reason => {
    const timings = vi.fn();
    const tm: AnswerTiming = { run: 3, kind: "voice", ended: null, marks: { sentence: 2 } };
    markVoiceSkipped(tm, 3, reason);
    markVoiceSkipped(tm, 2, "stale");
    sendTimings(tm, "done", { timings } as unknown as OkFilowBridge);
    expect(timings.mock.calls[0][0].voiceSkip).toBe(reason);
  });
