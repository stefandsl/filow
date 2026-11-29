// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { LangProvider } from "@filow/ui";
import { missingVoiceNotice } from "@/lib/buddy/text";
import { PreparedWaterCycle } from "./Teleprompter";

it.each(["it", "ru", "ja"] as const)("preserves the lesson and explains the English-only inventory in %s", async lang => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const control = vi.fn(async () => ({ phase: "explained", reading: { temperature: 10, dew: 9 } }));
  vi.stubGlobal("filow", { lesson: { control, onStop: () => () => {}, onDraft: () => () => {} } });
  const voice = { lang: "en-US", localService: true };
  const speak = vi.fn();
  vi.stubGlobal("speechSynthesis", { getVoices: () => [voice], speak, cancel: vi.fn() });
  vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const complete = vi.fn();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(() => root.render(<LangProvider lang={lang}><PreparedWaterCycle onClose={() => {}} onComplete={complete} /></LangProvider>));
    await act(() => host.querySelector<HTMLButtonElement>("section button")!.click());
    const notice = missingVoiceNotice(lang, lang);
    expect(host.querySelector("[role=status]")?.textContent).toBe(notice);
    if (lang === "it") {
      expect(speak.mock.calls[0][0]).toMatchObject({ voice, lang: "en-US" });
      speak.mock.calls[0][0].onend();
    } else {
      expect(log).toHaveBeenCalledWith("Lesson narration", "noMatchingVoice");
      expect(speak).not.toHaveBeenCalled();
    }
    expect(complete.mock.calls[0][0]).toContain("10");
    expect(complete.mock.calls[0][0]).toContain(notice);
  } finally {
    await act(() => root.unmount());
    host.remove();
    log.mockRestore();
    vi.unstubAllGlobals();
  }
});
