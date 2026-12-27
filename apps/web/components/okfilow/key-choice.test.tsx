// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { okfText } from "@/lib/buddy/text";
import { KeyChoice } from "./controls";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("KeyChoice: Record, then the keys", () => {
  let root: Root | null = null;
  let host: HTMLElement | null = null;
  afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });
  const t = okfText("en");
  const show = (value = "ctrl+alt+shift+h", onChange = vi.fn()) => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<KeyChoice label="Eye" value={value} choices={["ctrl+alt+shift+h", "ctrl+alt+shift+f7", "none"]} others={["ctrl+alt+shift+g"]} talk="ctrl+alt" t={t} onChange={onChange} />));
    return onChange;
  };
  const record = () => act(() => host!.querySelector<HTMLButtonElement>(".okf-key-record")!.click());
  const press = (code: string, mods: { ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean; metaKey?: boolean } = {}) => {
    const e = new KeyboardEvent("keydown", { code, bubbles: true, cancelable: true, ...mods });
    act(() => { window.dispatchEvent(e); });
    return e;
  };
  const note = () => host!.querySelector(".okf-key-note")?.textContent ?? null;

  it("records the keys, saves them and stops; a modifier alone waits; the keys go nowhere else", () => {
    const onChange = show();
    record();
    expect(note()).toBe(t("keyRecording"));
    expect(host!.querySelector("select")!.disabled).toBe(true);
    press("ShiftLeft", { shiftKey: true, ctrlKey: true });
    expect(onChange).not.toHaveBeenCalled();
    const e = press("KeyK", { ctrlKey: true, altKey: true, shiftKey: true });
    expect(onChange).toHaveBeenCalledWith("ctrl+alt+shift+k");
    expect(e.defaultPrevented).toBe(true);
    expect(note()).toBeNull();
    press("KeyJ", { ctrlKey: true, altKey: true, shiftKey: true }); // not recording any more
    expect(onChange).toHaveBeenCalledTimes(1);
  });
  it("Enter held on Record does not switch recording on and off", () => {
    const onChange = show();
    record();
    const e = new KeyboardEvent("keydown", { code: "Enter", key: "Enter", repeat: true, bubbles: true, cancelable: true });
    act(() => { window.dispatchEvent(e); });
    expect(e.defaultPrevented).toBe(true);
    expect(note()).toBe(t("keyRecording"));
    press("KeyK", { ctrlKey: true, altKey: true, shiftKey: true });
    expect(onChange).toHaveBeenCalledWith("ctrl+alt+shift+k");
  });
  it("refuses with the reason and keeps the old shortcut", () => {
    const onChange = show();
    record();
    press("KeyK", { ctrlKey: true, altKey: true });
    expect(note()).toBe(t("keyAltGr"));
    expect(host!.querySelector(".okf-key-note")!.className).toContain("okf-warn");
    record();
    press("KeyG", { ctrlKey: true, altKey: true, shiftKey: true });
    expect(note()).toBe(t("keyUsed"));
    record();
    press("KeyL", { metaKey: true });
    expect(note()).toBe(t("keyWin"));
    expect(onChange).not.toHaveBeenCalled();
  });
  it("Ctrl + Shift is kept with a note; Esc and Cancel stop without a change", () => {
    const onChange = show();
    record();
    press("F9", { ctrlKey: true, shiftKey: true });
    expect(onChange).toHaveBeenCalledWith("ctrl+shift+f9");
    expect(note()).toBe(t("keyCommon"));
    expect(host!.querySelector(".okf-key-note")!.className).toContain("okf-hint");
    record();
    press("Escape");
    record();
    act(() => host!.querySelector<HTMLButtonElement>(".okf-key-record")!.click()); // Cancel
    press("KeyM", { ctrlKey: true, altKey: true, shiftKey: true });
    expect(onChange).toHaveBeenCalledTimes(1);
  });
  it("a choice from the list is passed on (moved from pill-controls.test.tsx)", () => {
    const onChange = show();
    const sel = host!.querySelector("select")!;
    act(() => { sel.value = "ctrl+alt+shift+f7"; sel.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(onChange).toHaveBeenCalledWith("ctrl+alt+shift+f7");
  });
  it("a saved shortcut that now clashes with the talk keys says so", () => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<KeyChoice label="Eye" value="alt+shift+k" choices={["ctrl+alt+shift+h", "none"]} others={[]} talk="alt+shift" t={t} onChange={() => {}} />));
    expect(note()).toBe(t("keyTalk"));
  });
  it("a recorded shortcut shows first in the list", () => {
    show("ctrl+shift+f9");
    expect(Array.from(host!.querySelectorAll("option"), (o) => o.textContent)).toEqual(["Ctrl + Shift + F9","Ctrl + Alt + Shift + H", "Ctrl + Alt + Shift + F7", t("keyNone")]);
    expect(host!.querySelector("select")!.value).toBe("ctrl+shift+f9");
  });
});
