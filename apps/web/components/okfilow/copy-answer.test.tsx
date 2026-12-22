// @vitest-environment jsdom
// The answer's Copy button (panel and bubble): the shell copies, the button says so for a moment.
import fs from "node:fs";
import path from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LANGS } from "@filow/core";
import { okfText } from "@/lib/buddy/text";
import { AnswerBubble } from "./bubble";
import { COPIED_MS, CopyAnswer } from "./copy-answer";

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const read = (rel: string) => fs.readFileSync(path.join(here, rel), "utf8").replace(/\r\n/g, "\n");
const t = okfText("en");

async function mount(node: React.ReactElement) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(() => root.render(node));
  return { host, root, rerender: (n: React.ReactElement) => act(() => root.render(n)), done: async () => { await act(() => root.unmount()); host.remove(); } };
}
const button = (host: HTMLElement) => host.querySelector<HTMLButtonElement>("[data-testid=okf-copy-answer]");

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("CopyAnswer", () => {
  it("sends the whole answer to the shell, says Copied, then goes back", async () => {
    vi.useFakeTimers();
    const copyAnswer = vi.fn(async () => true);
    vi.stubGlobal("okFilow", { copyAnswer });
    const m = await mount(<CopyAnswer text="Open Settings, then Display." t={t} />);
    try {
      expect(button(m.host)!.textContent).toBe("Copy");
      expect(button(m.host)!.getAttribute("aria-label")).toBe("Copy the answer");
      await act(async () => { button(m.host)!.click(); });
      expect(copyAnswer).toHaveBeenCalledWith("Open Settings, then Display.");
      expect(button(m.host)!.textContent).toBe("Copied");
      expect(button(m.host)!.dataset.copied).toBe("1");
      await act(async () => { vi.advanceTimersByTime(COPIED_MS); });
      expect(button(m.host)!.textContent).toBe("Copy");
    } finally { await m.done(); }
  });

  it("says nothing new when the shell refused or failed", async () => {
    for (const copyAnswer of [vi.fn(async () => false), vi.fn(async () => { throw new Error("Denied"); })]) {
      vi.stubGlobal("okFilow", { copyAnswer });
      const m = await mount(<CopyAnswer text="An answer." t={t} />);
      try {
        await act(async () => { button(m.host)!.click(); });
        expect(copyAnswer).toHaveBeenCalledTimes(1);
        expect(button(m.host)!.textContent).toBe("Copy");
      } finally { await m.done(); }
    }
  });

  it("a new answer is not marked copied", async () => {
    vi.stubGlobal("okFilow", { copyAnswer: vi.fn(async () => true) });
    const m = await mount(<CopyAnswer text="First." t={t} />);
    try {
      await act(async () => { button(m.host)!.click(); });
      expect(button(m.host)!.textContent).toBe("Copied");
      await m.rerender(<CopyAnswer text="Second." t={t} />);
      expect(button(m.host)!.textContent).toBe("Copy");
    } finally { await m.done(); }
  });

  it("is not there without the shell's copy, or without text", async () => {
    vi.stubGlobal("okFilow", {});
    let m = await mount(<CopyAnswer text="An answer." t={t} />);
    expect(button(m.host)).toBeNull();
    await m.done();
    vi.stubGlobal("okFilow", { copyAnswer: vi.fn(async () => true) });
    m = await mount(<CopyAnswer text="  " t={t} />);
    expect(button(m.host)).toBeNull();
    await m.done();
  });

  it("has its words in every language", () => {
    for (const lang of LANGS) {
      const tt = okfText(lang);
      for (const k of ["copy", "copied", "copyAnswer"] as const) expect(tt(k), `${lang} ${k}`).toBeTruthy();
      if (lang !== "en") expect(tt("copyAnswer"), lang).not.toBe(t("copyAnswer"));
    }
  });
});

describe("the bubble's Copy", () => {
  it("is beside Close once the answer is whole, and copies what the bubble shows", async () => {
    const copyAnswer = vi.fn(async () => true);
    vi.stubGlobal("okFilow", { copyAnswer });
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    const text = "Click File. Then click Save as.";
    const m = await mount(<AnswerBubble mode="speaking" text={text} stopped={false} shown t={t} onClose={() => {}} />);
    try {
      const copy = button(m.host)!;
      expect(copy.className).toBe("okf-bubble-btn okf-bubble-copy");
      expect(m.host.querySelectorAll(".okf-bubble-close")).toHaveLength(1);
      expect(copy.nextElementSibling?.getAttribute("data-testid")).toBe("okf-bubble-close");
      await act(async () => { copy.click(); });
      expect(copyAnswer).toHaveBeenCalledWith(text);
      // still being written: no Copy (and no Close)
      await m.rerender(<AnswerBubble mode="thinking" text="Click" stopped={false} shown t={t} onClose={() => {}} />);
      expect(button(m.host)).toBeNull();
      // hidden bubble: not in the tab order
      await m.rerender(<AnswerBubble mode="speaking" text={text} stopped={false} shown={false} t={t} onClose={() => {}} />);
      expect(button(m.host)!.tabIndex).toBe(-1);
    } finally { await m.done(); }
  });
});

describe("wiring", () => {
  it("the panel shows Copy under a whole answer, and the shell copies through main", () => {
    expect(read("../../app/okfilow/panel/page.tsx")).toContain('{answer && mode !== "thinking" && <CopyAnswer text={answer} t={t} className="okf-link" />}');
    const preload = read("../../../desktop/okfilow-preload.js");
    expect(preload).toContain('copyAnswer: (text) => ipcRenderer.invoke("okfilow:copyAnswer", String(text ?? "")),');
    expect(read("../../../desktop/main.js")).toContain("copyText: (text) => { clipboard.writeText(text); return !INPUT_OFF; },");
  });
  it("a picture caption starts with Filow's mark, and the caption text keeps its ellipsis", () => {
    const media = read("./media-layer.tsx");
    expect(media).toContain('<span className="okf-media-caption" title={item.caption}>{item.caption && <FilowMark />}<span className="okf-media-caption-text">{item.caption}</span></span>');
    const css = read("../../app/okfilow/okfilow.css");
    expect(css).toMatch(/\n\.okf-media-caption-text \{[^}]*text-overflow: ellipsis;/);
  });
});
