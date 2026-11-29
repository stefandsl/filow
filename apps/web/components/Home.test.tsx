// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import Home from "../app/home/page";

vi.mock("@/components/LangSwitch", () => ({ useUiLang: () => ["en"] }));
describe("Home guide", () => {
  it("previews real steps on focus and restores the pinned guide without moving focus", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("filow", { okFilow: { showWhiteboard: async () => false } });
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    try {
      await act(() => root.render(<Home />));
      const row = (id: string) => host.querySelector<HTMLButtonElement>(`[data-home-entry="${id}"]`)!;
      await act(() => row("slides").click());
      await act(() => row("board").focus());
      expect(host.querySelector("[aria-current=true]")).toBe(row("slides"));
      expect(host.querySelector("[aria-pressed]")).toBeNull();
      expect(host.querySelector("h2")?.textContent).toBe(row("board").textContent);
      expect(Array.from(host.querySelectorAll(".home-lines i"), e => e.textContent))
        .toEqual(Array.from(host.querySelectorAll("#home-steps li"), e => e.textContent));
      const status = host.querySelector("[role=status]");
      expect(status?.textContent).toBe("");
      await act(async () => { host.querySelector<HTMLElement>(".home-open")!.click(); });
      expect(host.querySelector("[role=status]")).toBe(status);
      expect(status?.textContent).toBeTruthy();
      await act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
      expect(document.activeElement).toBe(row("board"));
      expect(host.querySelector("h2")?.textContent).toBe(row("slides").textContent);
      expect(host.querySelector("[role=status]")).toBeTruthy();
    } finally {
      await act(() => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    }
  });
});
