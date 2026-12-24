// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { recentQuestions, RECENT_MAX } from "@/lib/buddy/recent";
import { okfText } from "@/lib/buddy/text";
import { RecentQuestions } from "./recent-questions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("recentQuestions: the presenter's last questions, newest first", () => {
  it("takes only the presenter's questions, newest first, at most RECENT_MAX", () => {
    const h = [
      { role: "user" as const, text: "one" }, { role: "assistant" as const, text: "a1" },
      { role: "user" as const, text: "two" }, { role: "assistant" as const, text: "a2" },
      { role: "user" as const, text: "from the phone", source: "phone" as const, device: "p1" }, { role: "assistant" as const, text: "a3", source: "phone" as const, device: "p1" },
      { role: "user" as const, text: "three" }, { role: "assistant" as const, text: "a4" },
      { role: "user" as const, text: "four" }, { role: "assistant" as const, text: "a5" },
    ];
    expect(RECENT_MAX).toBe(3);
    expect(recentQuestions(h)).toEqual(["four", "three", "two"]);
  });
  it("a question asked twice shows once, where it was last asked; blank and spaced text is cleaned", () => {
    const h = [
      { role: "user" as const, text: "What is  this?" }, { role: "assistant" as const, text: "x" },
      { role: "user" as const, text: "   " }, { role: "assistant" as const, text: "y" },
      { role: "user" as const, text: "Other" }, { role: "assistant" as const, text: "z" },
      { role: "user" as const, text: " what is this? " }, { role: "assistant" as const, text: "w" },
    ];
    expect(recentQuestions(h)).toEqual(["what is this?", "Other"]);
    expect(recentQuestions([])).toEqual([]);
  });
});

describe("RecentQuestions: the list with Ask again", () => {
  let root: Root | null = null;
  let host: HTMLElement | null = null;
  afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });
  const t = okfText("en");
  const show = (questions: string[], disabled = false) => {
    const onAsk = vi.fn();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<RecentQuestions questions={questions} disabled={disabled} onAsk={onAsk} t={t} />));
    return onAsk;
  };
  it("lists each question with its own Ask again; a click asks that question", () => {
    const onAsk = show(["four", "three"]);
    const items = host!.querySelectorAll(".okf-recent li");
    expect(items).toHaveLength(2);
    expect(host!.querySelector(".okf-recent h2")?.textContent).toBe(t("recentTitle"));
    expect(items[0].querySelector(".okf-recent-q")?.textContent).toBe("four");
    expect(items[0].querySelector(".okf-recent-q")?.getAttribute("title")).toBe("four");
    const again = items[1].querySelector("button")!;
    expect(again.textContent).toBe(t("askAgain"));
    expect(again.getAttribute("aria-label")).toBe(`${t("askAgain")}: three`);
    act(() => again.click());
    expect(onAsk).toHaveBeenCalledWith("three");
  });
  it("nothing asked yet: no list at all", () => {
    show([]);
    expect(host!.querySelector(".okf-recent")).toBeNull();
  });
  it("while an answer runs or the mic listens, Ask again is off", () => {
    const onAsk = show(["four"], true);
    const again = host!.querySelector<HTMLButtonElement>(".okf-recent button")!;
    expect(again.disabled).toBe(true);
    act(() => again.click());
    expect(onAsk).not.toHaveBeenCalled();
  });
  it("has its words in every language", () => {
    for (const l of ["en", "it", "ro", "ru", "ja"] as const) {
      const tl = okfText(l);
      for (const k of ["recentTitle", "askAgain"] as const) expect(tl(k), `${l} ${k}`).not.toBe(k);
    }
  });
});

describe("the panel wiring", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const panel = fs.readFileSync(path.join(here, "../../app/okfilow/panel/page.tsx"), "utf8").replace(/\r\n/g, "\n");
  it("shows the list from the history, asks again the way the type box asks, and updates on every save", () => {
    expect(panel).toContain("<RecentQuestions questions={recent} disabled={capturing || answering || lessonEntry} onAsk={askTyped} t={t} />");
    expect(panel).toMatch(/onSubmit=\{\(e\) => \{\n\s+e\.preventDefault\(\);\n\s+if \(askTyped\(typed\)\) setTyped\(""\);/);
    const saves = panel.match(/(?<!function )saveHistory\(/g)?.length ?? 0;
    const shown = panel.match(/setRecent\(recentQuestions\(/g)?.length ?? 0;
    expect(saves).toBeGreaterThan(1);
    expect(shown).toBe(saves + 1); // every save, and the first load, shows the list again
    expect(panel).toMatch(/history\.current = loadHistory\(\);\n\s+setRecent\(recentQuestions\(history\.current\)\);/);
    for (const m of panel.matchAll(/(?<!function )saveHistory\(([^)]*)\);/g)) expect(panel.slice(m.index, m.index + 200), m[0]).toMatch(/setRecent\(recentQuestions\(/);
  });
});
