import { describe, expect, it } from "vitest";
import { centeredRms, createMicMeter } from "./mic-meter";

describe("microphone display scale", () => {
  it("rejects DC and measures the same AC on a biased input", () => {
    expect(centeredRms(new Float32Array(1600).fill(.25))).toBe(0);
    expect(centeredRms(Float32Array.of(.24,.26))).toBeCloseTo(.01);
    expect(centeredRms(new Float32Array())).toBe(0);
  });
  it.each([-45, -18])("follows syllables at %i dBFS", db => {
    const meter = createMicMeter();
    const voice = 10 ** (db / 20);
    expect(meter(voice, 100)).toBeGreaterThan(.5);
    expect(meter(voice / 8, 100)).toBeLessThan(.5);
    expect(meter(0, 100)).toBe(0);
  });
});
