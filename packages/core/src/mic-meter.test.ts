import { describe, expect, it } from "vitest";
import { centeredRms, createMicMeter } from "./mic-meter";

describe("microphone display scale", () => {
  it("rejects DC and measures the same AC on a biased input", () => {
    expect(centeredRms(new Float32Array(1600).fill(.25))).toBe(0);
    expect(centeredRms(Float32Array.of(.24,.26))).toBeCloseTo(.01);
    expect(centeredRms(new Float32Array())).toBe(0);
  });
  it.each([-40, -50, -55])("keeps a steady %i dBFS room quiet from opening", db => {
    const meter = createMicMeter();
    expect(meter(0, 16)).toBe(0); // Analyser startup can deliver an empty frame.
    for (let ms = 0; ms <= 6000; ms += 50) {
      expect(meter(10 ** (db / 20), 50)).toBeLessThan(.2);
    }
  });
  it.each([-45, -18])("follows syllables at %i dBFS", db => {
    const meter = createMicMeter();
    meter(10 ** (-70 / 20), 50);
    const voice = 10 ** (db / 20);
    expect(meter(voice, 100)).toBeGreaterThan(.5);
    expect(meter(voice / 8, 100)).toBeLessThan(.5);
    expect(meter(0, 100)).toBe(0);
  });
});
