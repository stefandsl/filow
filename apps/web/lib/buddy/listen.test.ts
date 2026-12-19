import { describe, expect, it } from "vitest";
import { createVad } from "./listen";

// One level every 100 ms, as the microphone gives them (the peak of 100 ms, times 2.5).
const SPEECH = [0.42, 0.18, 0.35, 0.5, 0.12, 0.3, 0.44, 0.16, 0.38, 0.22];
const FAN = [0.1, 0.11, 0.1, 0.12, 0.09, 0.11];
const QUIET = [0.004];
const take = (levels: number[], ms: number) => Array.from({ length: ms / 100 }, (_, i) => levels[i % levels.length]);

/** Milliseconds at which the detector ends the question, or -1. */
function endOf(levels: number[], vad = createVad()) {
  for (let i = 0; i < levels.length; i++) if (vad.push(levels[i], i * 100)) return i * 100;
  return -1;
}

describe("hands-free end of speech", () => {
  it("ends a question that began the instant the microphone opened", () => {
    const end = endOf([...take(SPEECH, 2000), ...take(QUIET, 5000)]);
    expect(end).toBeGreaterThanOrEqual(2900);
    expect(end).toBeLessThanOrEqual(3200);
  });
  it("also when that question had no quiet moment in it", () => {
    const end = endOf([...take([0.42, 0.3, 0.5, 0.28, 0.44, 0.36], 1500), ...take(QUIET, 5000)]);
    expect(end).toBeGreaterThanOrEqual(2400);
    expect(end).toBeLessThanOrEqual(2700);
  });
  it("does not take the end of the wake words for the question", () => {
    const vad = createVad();
    const wake = [...take([0.4, 0.3, 0.5, 0.2, 0.35], 500), ...take(QUIET, 2000)];
    expect(endOf(wake, vad)).toBe(-1);
    expect(vad.heardSpeech).toBe(false);
    expect(endOf([...wake, ...take(SPEECH, 1500), ...take(QUIET, 3000)])).toBeGreaterThanOrEqual(4900);
  });
  it("does so over a fan that was already on", () => {
    const end = endOf([...take(SPEECH, 2000), ...take(FAN, 5000)]);
    expect(end).toBeGreaterThanOrEqual(2900);
    expect(end).toBeLessThanOrEqual(3200);
  });
  it("ends the question when a fan starts while the user speaks and stays on", () => {
    const end = endOf([...take(QUIET, 1000), ...take(SPEECH, 2000), ...take(FAN, 8000)]);
    expect(end).toBeGreaterThanOrEqual(3900);
    expect(end).toBeLessThanOrEqual(4300);
  });
  it("hears soft last words over the room", () => {
    const soft = [0.065, 0.075, 0.07]; // above 1.9 times the room (0.033), below 2.5 times
    const end = endOf([...take([0.033], 1000), ...take(SPEECH, 1500), ...take(soft, 900), ...take([0.033], 5000)]);
    expect(end).toBeGreaterThanOrEqual(4300);
    expect(end).toBeLessThanOrEqual(4600);
  });
  it("keeps the question open over a pause for thought", () => {
    expect(endOf([...take(SPEECH, 1000), ...take(QUIET, 800), ...take(SPEECH, 1000)])).toBe(-1);
  });
  it("does not take a fan that is switched off for speech", () => {
    const vad = createVad();
    expect(endOf([...take(FAN, 4000), ...take(QUIET, 6000)], vad)).toBe(-1);
    expect(vad.heardSpeech).toBe(false);
  });
});
