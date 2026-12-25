// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { okfText } from "@/lib/buddy/text";
import { clearSpeed, readSpeed, rememberSpeed, SPEED_KEY, SPEED_MAX, speedRecord, STAGES, subscribeSpeed, type SpeedRecord } from "@/lib/buddy/speed";
import { sendTimings, type AnswerTiming } from "@/app/okfilow/panel/timings";
import { SpeedHistory } from "./speed-history";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const tm = (kind: "voice" | "typed", marks: Record<string, number>): AnswerTiming => ({ run: 1, kind, marks, ended: null });

describe("speedRecord: one answer's stages, one after the other", () => {
  it("a spoken answer: listen, screen, think, reply; first = question to first sound", () => {
    const r = speedRecord(tm("voice", { release: 1000, heard: 1400, captured: 1700, fetchStart: 1750, firstToken: 2900, text: 3000, voice: 3300 }), "done")!;
    expect(STAGES).toEqual(["listen", "look", "think", "reply"]);
    expect(r).toEqual({ at: 1000, kind: "voice", end: "done", stages: { listen: 400, look: 300, think: 1200, reply: 400 }, first: 2300 });
  });
  it("a typed answer without voice: no listen, the reply ends at the first text", () => {
    const r = speedRecord(tm("typed", { asked: 5000, captured: 5100, firstToken: 6000, text: 6050 }), "done")!;
    expect(r.stages).toEqual({ look: 100, think: 900, reply: 50 });
    expect(r.first).toBe(1050);
  });
  it("a missing mark joins its time to the next stage; a mark out of order is left out", () => {
    expect(speedRecord(tm("typed", { asked: 0, firstToken: 800, voice: 1000 }), "done")!.stages).toEqual({ think: 800, reply: 200 });
    expect(speedRecord(tm("typed", { asked: 1000, captured: 900, firstToken: 1500 }), "done")!.stages).toEqual({ think: 500 });
  });
  it("stopped before any word: kept with no first time; ends that are not an answer are not kept", () => {
    const r = speedRecord(tm("typed", { asked: 0, captured: 200 }), "stopped")!;
    expect(r.first).toBeNull();
    expect(r.end).toBe("stopped");
    for (const end of ["agent", "whiteboard", "dismissed"]) expect(speedRecord(tm("typed", { asked: 0 }), end)).toBeNull();
    expect(speedRecord(tm("typed", {}), "done")).toBeNull(); // no start: nothing to measure from
  });
});

describe("the kept answers: the last few, numbers only, on this PC", () => {
  beforeEach(() => { localStorage.clear(); clearSpeed(); });
  const rec = (at: number): SpeedRecord => ({ at, kind: "typed", end: "done", stages: { think: 100 }, first: 100 });
  it("newest first, at most SPEED_MAX, saved, and listeners told", () => {
    const told = vi.fn();
    const off = subscribeSpeed(told);
    for (let i = 1; i <= SPEED_MAX + 3; i++) rememberSpeed(rec(i));
    off();
    expect(SPEED_MAX).toBe(10);
    expect(readSpeed().map((r) => r.at)).toEqual([13, 12, 11, 10, 9, 8, 7, 6, 5, 4]);
    expect(told).toHaveBeenCalledTimes(SPEED_MAX + 3);
    expect(JSON.parse(localStorage.getItem(SPEED_KEY)!)).toHaveLength(SPEED_MAX);
    expect(readSpeed()).toBe(readSpeed()); // the same list until it changes (useSyncExternalStore)
  });
  it("what is read back is checked: words outside the fixed lists and text are dropped", () => {
    localStorage.setItem(SPEED_KEY, JSON.stringify([
      rec(1), { at: 2, kind: "typed", end: "done", stages: { think: 5, secret: "what I asked" }, first: 5 },
      { at: "x", kind: "typed", end: "done", stages: {}, first: 1 }, { at: 3, kind: "phone", end: "done", stages: {}, first: null }, "junk",
    ]));
    clearSpeed(false);
    expect(readSpeed()).toEqual([rec(1), { at: 2, kind: "typed", end: "done", stages: { think: 5 }, first: 5 }]);
    localStorage.setItem(SPEED_KEY, "{broken");
    clearSpeed(false);
    expect(readSpeed()).toEqual([]);
  });
  it("sendTimings keeps the answer once, when it ends", () => {
    const t = tm("typed", { asked: 0, captured: 10, firstToken: 50, text: 60 });
    sendTimings(t, "done", null);
    sendTimings(t, "stopped", null);
    expect(readSpeed()).toHaveLength(1);
    expect(readSpeed()[0].end).toBe("done");
  });
});

describe("SpeedHistory: a bar per answer, a colour per stage", () => {
  let root: Root | null = null;
  let host: HTMLElement | null = null;
  afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });
  const t = okfText("en");
  const show = (records: SpeedRecord[]) => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<SpeedHistory records={records} t={t} lang="en" />));
  };
  const a: SpeedRecord = { at: Date.UTC(2026, 11, 25, 9, 5), kind: "voice", end: "done", stages: { listen: 400, look: 300, think: 1200, reply: 400 }, first: 2300 };
  const b: SpeedRecord = { at: Date.UTC(2026, 11, 25, 9, 7), kind: "typed", end: "stopped", stages: { look: 100, think: 1050 }, first: null };
  it("nothing kept yet: no section", () => {
    show([]);
    expect(host!.querySelector(".okf-speed")).toBeNull();
  });
  it("a closed section with a legend; each row has stage pieces sized against the slowest answer", () => {
    show([a, b]);
    const box = host!.querySelector<HTMLDetailsElement>("details.okf-speed")!;
    expect(box.open).toBe(false);
    expect(box.querySelector("summary")!.textContent).toBe(t("speedTitle"));
    expect(Array.from(box.querySelectorAll(".okf-speed-legend li"), (li) => li.textContent)).toEqual([t("speedListen"), t("speedLook"), t("speedThink"), t("speedReply")]);
    const rows = box.querySelectorAll(".okf-speed-row");
    expect(rows).toHaveLength(2);
    const pieces = rows[0].querySelectorAll<HTMLElement>(".okf-speed-seg");
    expect(Array.from(pieces, (p) => p.dataset.stage)).toEqual(["listen", "look", "think", "reply"]);
    // the slowest answer (2300 ms) fills the bar
    expect(Array.from(pieces, (p) => p.style.width)).toEqual(["17.391%", "13.043%", "52.174%", "17.391%"]);
    expect(rows[0].querySelector(".okf-speed-time")!.textContent).toBe("2.3 s");
    expect(rows[1].querySelector(".okf-speed-time")!.textContent).toBe(t("speedStopped"));
    expect(rows[0].getAttribute("aria-label")).toContain(`${t("speedThink")} 1.2 s`);
    expect(pieces[2].getAttribute("title")).toBe(`${t("speedThink")} 1.2 s`);
  });
  it("has its words in every language", () => {
    for (const l of ["en", "it", "ro", "ru", "ja"] as const) {
      const tl = okfText(l);
      for (const k of ["speedTitle", "speedHint", "speedListen", "speedLook", "speedThink", "speedReply", "speedVoice", "speedTyped", "speedStopped", "speedError"] as const) expect(tl(k), `${l} ${k}`).not.toBe(k);
    }
  });
});

describe("the panel wiring", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const panel = fs.readFileSync(path.join(here, "../../app/okfilow/panel/page.tsx"), "utf8").replace(/\r\n/g, "\n");
  it("shows the kept answers, and Forget this conversation forgets them too", () => {
    expect(panel).toContain("const speed = useSyncExternalStore(subscribeSpeed, readSpeed, noSpeed);");
    expect(panel).toContain("<SpeedHistory records={speed} t={t} lang={lang} />");
    expect(panel).toMatch(/history\.current = \[\]; saveHistory\(\[\]\);[^\n]*clearSpeed\(\);/);
  });
});
