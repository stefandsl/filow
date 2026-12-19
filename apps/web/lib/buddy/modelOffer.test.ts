import { describe, expect, it } from "vitest";
import { isInstalled, modelOffer, readAgain, type Ready } from "./modelOffer";

const all: Ready = { local: true, freellm: true, cloud: true };

describe("the offer before the first question", () => {
  it("says nothing while the chosen model can answer, or while that is not known", () => {
    for (const route of ["local", "freellm", "cloud"] as const) expect(modelOffer(route, all)).toBeNull();
    expect(modelOffer("cloud", null)).toBeNull();
    expect(modelOffer("local", { ...all, local: null })).toBeNull();
  });

  it("offers this PC first, then FreeLLMAPI, then the cloud", () => {
    expect(modelOffer("cloud", { ...all, cloud: false })).toEqual({ why: "cloud", use: "local" });
    expect(modelOffer("freellm", { ...all, freellm: false })).toEqual({ why: "freellm", use: "local" });
    expect(modelOffer("local", { ...all, local: "memory" })).toEqual({ why: "memory", use: "freellm" });
    expect(modelOffer("local", { local: "download", freellm: false, cloud: true })).toEqual({ why: "download", use: "cloud" });
  });

  it("never offers a model that cannot answer, or that is not known to", () => {
    expect(modelOffer("cloud", { local: null, freellm: false, cloud: false })).toEqual({ why: "cloud", use: null });
    expect(modelOffer("cloud", { local: "disk", freellm: true, cloud: false })).toEqual({ why: "cloud", use: "freellm" });
  });

  it("offers nothing online while Offline is on", () => {
    expect(modelOffer("local", { ...all, local: "disk" }, true)).toEqual({ why: "disk", use: null });
  });

  it("reads again only when the answer can have changed, and never during a take", () => {
    const read = { setup: "auto", route: "local" as const }, now = { ...read, offered: false };
    expect(readAgain(null, now)).toBe(true);
    expect(readAgain({ ...read, ready: all }, now)).toBe(false);
    expect(readAgain({ ...read, ready: all }, { ...now, offered: true })).toBe(true);
    expect(readAgain({ ...read, ready: all }, { ...now, setup: "light" })).toBe(true);
    // FreeLLMAPI was set up in Settings meanwhile, and is chosen now
    expect(readAgain({ ...read, ready: { ...all, freellm: false } }, { ...now, route: "freellm" })).toBe(true);
    expect(readAgain({ ...read, ready: null }, now)).toBe(true);
    expect(readAgain({ ...read, ready: { ...all, local: null } }, now)).toBe(true);
    expect(readAgain(null, { ...now, offered: true, takeRunning: true })).toBe(false);
  });

  it("finds a model by its tag; no tag means latest", () => {
    expect(isInstalled("qwen3-vl:4b", ["gemma4:e4b", "qwen3-vl:4b"])).toBe(true);
    expect(isInstalled("lfm3-vl", ["lfm3-vl:latest"])).toBe(true);
    expect(isInstalled("lfm3-vl:latest", ["lfm3-vl"])).toBe(true);
    expect(isInstalled("qwen3-vl:8b", ["qwen3-vl:4b", "qwen3-vl"])).toBe(false);
  });
});
