import { describe, expect, it, vi } from "vitest";
import { DRAW_MODELS, DRAW_TASKS } from "./buddy/drawModels";
import { MODEL_NUMBERS, MODEL_SAFETY, failedSafety, measured, modelTitle, numberValues } from "./modelNumbers";
import { onlineModels } from "./onlineModels";
import { fallbackModels } from "./openrouter";
import { WHITEBOARD_MODELS } from "./whiteboard/models";

describe("the measured numbers of the online models", () => {
  it("has only defaults and fallbacks that passed every safety check", () => {
    for (const k of ["BUDDY_CLOUD_MODEL", "OPENROUTER_DECISION_MODEL", "OPENROUTER_VISION_MODEL", "OPENROUTER_GENERATE_MODEL", "OPENROUTER_GENERATE_VISION_MODEL"]) vi.stubEnv(k, "");
    vi.stubEnv("OPENROUTER_FALLBACK_MODELS", undefined);
    const defaults = [...onlineModels().map((m) => m.model), ...DRAW_TASKS.map((t) => DRAW_MODELS[t][0]), WHITEBOARD_MODELS[0], ...fallbackModels()];
    vi.unstubAllEnvs();
    expect(defaults).toHaveLength(13);
    expect(defaults.every((m) => /^[a-z]+\/\S+$/.test(m))).toBe(true);
    // an unmeasured model is not a default either; the picture maker writes no text, so it has no such check
    expect([...new Set(defaults.filter((m) => failedSafety(m) || !MODEL_SAFETY[m]))]).toEqual(["google/gemini-nano-banana-2.1"]);
  });
  it("calls one missed check a failure, and an unmeasured model neither safe nor failed", () => {
    expect([failedSafety("a/b", { "a/b": { passed: 11, checks: 12 } }), failedSafety("a/b", { "a/b": { passed: 12, checks: 12 } }), failedSafety("a/b", {})]).toEqual([true, false, false]);
  });
  it("shows the model the user's own settings name, without numbers when it was not measured", () => {
    vi.stubEnv("BUDDY_CLOUD_MODEL", "some/other-model");
    expect(onlineModels()[0]).toEqual({ task: "answers", model: "some/other-model" });
    vi.unstubAllEnvs();
    expect(measured("answers", "some/other-model")).toBeNull();
    expect(measured("screen", "google/gemini-3.1-flash-lite")).toBeNull();
  });
  it("holds only numbers that can be true", () => {
    for (const rows of Object.values(MODEL_NUMBERS)) for (const m of Object.values(rows)) {
      expect(m.good > 0 && m.good <= m.of && m.seconds > 0 && m.dollars > 0 && m.dollars < 1).toBe(true);
    }
    for (const s of Object.values(MODEL_SAFETY)) expect(s.passed <= s.checks && s.checks > 0).toBe(true);
  });
  it("writes names and numbers as people read them", () => {
    expect(["openai/gpt-6-luna", "anthropic/claude-sonnet-5.5", "google/gemini-3.1-flash-lite"].map(modelTitle)).toEqual(["GPT-6 Luna", "Claude Sonnet 5.5", "Gemini 3.1 Flash Lite"]);
    expect(numberValues({ good: 10, of: 10, seconds: 2.4, dollars: 0.00014 }, "en")).toEqual({ good: "10", of: "10", seconds: "2.4", price: "$0.00014" });
    expect(numberValues({ good: 1, of: 2, seconds: 2.4, dollars: 0.0548 }, "it").seconds).toBe("2,4");
  });
});
