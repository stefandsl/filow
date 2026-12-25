// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { okfText } from "@/lib/buddy/text";
import { formatElapsed, Stopwatch } from "@/lib/buddy/elapsed";
import { AnswerControls } from "./controls";
import { ElapsedTime } from "./elapsed-time";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("formatElapsed: m:ss, h:mm:ss past an hour", () => {
  it("reads like a stopwatch", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(999)).toBe("0:00");
    expect(formatElapsed(1000)).toBe("0:01");
    expect(formatElapsed(59_999)).toBe("0:59");
    expect(formatElapsed(60_000)).toBe("1:00");
    expect(formatElapsed(10 * 60_000 + 5_000)).toBe("10:05");
    expect(formatElapsed(3_600_000 + 61_000)).toBe("1:01:01");
    expect(formatElapsed(-5)).toBe("0:00");
    expect(formatElapsed(Number.NaN)).toBe("0:00");
  });
});

describe("Stopwatch: paused time does not count", () => {
  it("counts from the start, stands still while paused, carries on after", () => {
    const w = new Stopwatch(1000);
    expect(w.elapsed(4000)).toBe(3000);
    w.pause(4000);
    w.pause(4500); // a second pause changes nothing
    expect(w.elapsed(9000)).toBe(3000);
    w.resume(9000);
    w.resume(9500); // nor a second resume
    expect(w.elapsed(10_000)).toBe(4000);
    expect(w.elapsed(500)).toBe(0); // a clock that went back never shows less than nothing
  });
});

describe("ElapsedTime beside Stop", () => {
  let root: Root | null = null;
  let host: HTMLElement | null = null;
  let now = 0;
  beforeEach(() => { vi.useFakeTimers(); now = 0; vi.spyOn(performance, "now").mockImplementation(() => now); });
  afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; vi.useRealTimers(); vi.restoreAllMocks(); });
  const t = okfText("en");
  const mount = (node: React.ReactNode) => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(node));
  };
  const tick = (ms: number) => act(() => { now += ms; vi.advanceTimersByTime(ms); });
  it("starts at 0:00 when shown and counts the seconds; a timer, never a live announcement", () => {
    mount(<ElapsedTime paused={false} t={t} />);
    const el = host!.querySelector(".okf-elapsed")!;
    expect(el.textContent).toBe("0:00");
    expect(el.getAttribute("role")).toBe("timer");
    expect(el.getAttribute("aria-live")).toBe("off");
    expect(el.getAttribute("aria-label")).toBe(t("elapsed"));
    tick(1000);
    expect(el.textContent).toBe("0:01");
    tick(64_000);
    expect(el.textContent).toBe("1:05");
  });
  it("stands still while the answer is paused", () => {
    mount(<ElapsedTime paused={false} t={t} />);
    tick(3000);
    act(() => root!.render(<ElapsedTime paused t={t} />));
    tick(10_000);
    expect(host!.querySelector(".okf-elapsed")!.textContent).toBe("0:03");
    act(() => root!.render(<ElapsedTime paused={false} t={t} />));
    tick(2000);
    expect(host!.querySelector(".okf-elapsed")!.textContent).toBe("0:05");
  });
  it("sits right before Stop in the controls, only while Stop shows, and starts again for the next answer", () => {
    const view = (stop: boolean) => <AnswerControls view={{ first: stop ? "pause" : null, stop }} t={t} pauseKey="Ctrl" onAction={() => {}} timer={<ElapsedTime paused={false} t={t} />} />;
    mount(view(true));
    const ctls = host!.querySelector('[data-testid="okf-ctls"]')!;
    const kids = Array.from(ctls.children).map((c) => c.className.split(" ")[0]);
    expect(kids.indexOf("okf-elapsed")).toBe(kids.indexOf("okf-stop") - 1);
    tick(7000);
    expect(host!.querySelector(".okf-elapsed")!.textContent).toBe("0:07");
    act(() => root!.render(view(false)));
    expect(host!.querySelector(".okf-elapsed")).toBeNull();
    act(() => root!.render(view(true)));
    expect(host!.querySelector(".okf-elapsed")!.textContent).toBe("0:00");
  });
  it("a new key (the next question, or an action) starts at 0:00 though Stop stays", () => {
    const view = (key: string) => <AnswerControls view={{ first: null, stop: true }} t={t} pauseKey="Ctrl" onAction={() => {}} timer={<ElapsedTime key={key} paused={false} t={t} />} />;
    mount(view("1"));
    tick(9000);
    expect(host!.querySelector(".okf-elapsed")!.textContent).toBe("0:09");
    act(() => root!.render(view("2")));
    expect(host!.querySelector(".okf-elapsed")!.textContent).toBe("0:00");
    tick(2000);
    act(() => root!.render(view("2-acting")));
    expect(host!.querySelector(".okf-elapsed")!.textContent).toBe("0:00");
  });
  it("has its words in every language", () => {
    for (const l of ["en", "it", "ro", "ru", "ja"] as const) expect(okfText(l)("elapsed"), l).not.toBe("elapsed");
  });
});

describe("the panel wiring", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const panel = fs.readFileSync(path.join(here, "../../app/okfilow/panel/page.tsx"), "utf8").replace(/\r\n/g, "\n");
  it("the panel's controls carry the timer, paused with the answer", () => {
    expect(panel).toContain("timer={<ElapsedTime key={`${answerNo}${mode === \"acting\" ? \"-acting\" : \"\"}`} paused={answering && paused} t={t} />}");
    // every question counts again, even one asked while the last answer still runs (Stop never goes away)
    expect(panel).toMatch(/const ask = useCallback\([\s\S]*?setStopped\(false\);\n\s+setAnswerNo\(\(n\) => n \+ 1\);/);
  });
});
