import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { createPrompterActions } from "./prompter-actions";

const origin = "http://localhost:1234";
it("routes concurrent Home commands once and delivers them only after their consumer is ready", async () => {
  let url = origin + "/home";
  const wc = Object.assign(new EventEmitter(), { getURL: () => url, send: vi.fn(), mainFrame: {} });
  const win = { webContents: wc, isDestroyed: () => false, loadURL: vi.fn(async (next: string) => { url = next; }) };
  const actions = createPrompterActions(win, origin, () => false);
  const screen = actions.send("screen:hotkey");
  const pair = actions.send("session:needCode");
  actions.ready(wc.mainFrame, "page");
  await screen;
  expect(wc.send.mock.calls).toEqual([["screen:hotkey"]]);
  actions.ready(wc.mainFrame, "session");
  expect(await pair).toBe(true);
  expect(wc.send).toHaveBeenLastCalledWith("session:needCode");
  expect(win.loadURL).toHaveBeenCalledTimes(1);
});

it("preserves a take and rejects readiness from a different frame", async () => {
  let url = origin + "/home";
  const wc = Object.assign(new EventEmitter(), { getURL: () => url, send: vi.fn(), mainFrame: {} });
  const win = { webContents: wc, isDestroyed: () => false, loadURL: vi.fn() };
  const actions = createPrompterActions(win, origin, () => true);
  expect(await actions.send("lesson:board")).toBe(false);
  expect(win.loadURL).not.toHaveBeenCalled();
  url = origin + "/";
  const revoke = actions.send("okfilow:phoneAskOff", ["phone"]);
  actions.ready({}, "session");
  actions.ready(wc.mainFrame, "page");
  expect(wc.send).not.toHaveBeenCalled();
  actions.ready(wc.mainFrame, "session");
  expect(await revoke).toBe(true);
  expect(wc.send).toHaveBeenCalledWith("okfilow:phoneAskOff", "phone");
});

it("times out a shared navigation, permits a retry and reports a missed readiness signal", async () => {
  vi.useFakeTimers();
  try {
    let url = origin + "/home";
    const wc = Object.assign(new EventEmitter(), { getURL: () => url, send: vi.fn(), mainFrame: {} });
    const loadURL = vi.fn().mockImplementationOnce(() => new Promise(() => {}))
      .mockImplementationOnce(async (next: string) => { url = next; });
    const notice = vi.fn();
    const actions = createPrompterActions({ webContents: wc, loadURL, isDestroyed: () => false }, origin, () => false, notice);
    const first = actions.send("screen:hotkey");
    const second = actions.send("lesson:board");
    await vi.advanceTimersByTimeAsync(10000);
    expect(await Promise.all([first, second])).toEqual([false, false]);
    expect(notice).toHaveBeenCalledTimes(1);

    const retry = actions.send("lesson:board");
    await vi.advanceTimersByTimeAsync(10000);
    expect(await retry).toBe(false);
    expect(loadURL).toHaveBeenCalledTimes(2);
    expect(notice).toHaveBeenCalledTimes(2);
    actions.ready(wc.mainFrame, "page");
    expect(wc.send).not.toHaveBeenCalled();
    expect(await actions.send("lesson:board")).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

it("inventories main-window sends, broadcasts and routed prompter commands", () => {
  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  const preload = readFileSync(new URL("./preload.js", import.meta.url), "utf8");
  // Commands need a mounted consumer. Each state notification has a current-state getter.
  // Draft/stop, audio and daily speech belong to a specific ongoing operation.
  const commands = ["lesson:board", "okfilow:phoneAskOff", "screen:hotkey", "session:needCode"];
  const snapshots = ["localai:status", "offline", "points:changed", "remote:status", "screen:settings",
    "setup:progress", "slideshow", "stt:status", "ui:preferencesChanged", "update:status", "window:fullScreen"];
  const getters = ["localai:status", "offline:get", "points:status", "remote:status", "screen:settings",
    "setup:status", "slideshow:state", "stt:status", "ui:getPreferences", "update:status", "window:isFullScreen"];
  for (const getter of getters) expect(preload).toContain(`ipcRenderer.invoke("${getter}")`);
  const owned = ["daily:speech", "lesson:draft", "lesson:stopped", "stt:result"];
  const inventory = [...commands, ...snapshots, ...owned].sort();
  const subscriptions = [...preload.matchAll(/ipcRenderer\.on\(([^,]+)/g)].map(m => JSON.parse(m[1]));
  expect(subscriptions.sort()).toEqual(inventory);
  const modules = ["window-controls.js", "day-by-day.js"].map(file => readFileSync(new URL(file, import.meta.url), "utf8"));
  const sources = [main, ...modules].join("\n");
  const channels = Array.from(sources.matchAll(/(?:\.send|sttBroadcast)\(\s*([^,)]+)/g), m => m[1].trim());
  expect(channels.filter(c => c === "channel")).toHaveLength(2); // sttBroadcast declaration and forwarding
  const sent = channels.filter(c => c !== "channel").map(c => c === "STATE_CHANNEL"
    ? JSON.parse(sources.match(/const STATE_CHANNEL = ("[^"]+")/)![1]) : JSON.parse(c));
  expect([...new Set(sent)].sort()).toEqual(inventory);
  for (const command of commands) {
    expect(main).not.toContain(`webContents.send("${command}"`);
    expect(main).toContain(`prompterActions?.send("${command}"`);
  }
});
