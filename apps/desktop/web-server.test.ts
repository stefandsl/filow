import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
class Child extends EventEmitter {
  postMessage = vi.fn<(message: { id: number; token?: string; qa?: boolean; qaSocketLog?: string; qaProbeOutbound?: string; changes?: Record<string, unknown> }) => void>();
  kill = vi.fn(() => this.emit("exit", 1));
  ack() { this.emit("message", { type: "ack", id: this.postMessage.mock.lastCall![0].id }); }
}
function setup(overrides: Record<string, unknown> = {}) {
  vi.useFakeTimers();
  const children: Child[] = [];
  const { env: extraEnv, ...rest } = overrides;
  const env = { FILOW_DESKTOP_TOKEN: "private", FILOW_OFFLINE: "", PUBLIC_ORIGIN: "old", ...(extraEnv as Record<string, string> | undefined) };
  const fork = vi.fn((_env: Record<string, string>) => { const c = new Child(); children.push(c); return c; });
  const fatal = vi.fn(), log = vi.fn();
  const server = require("./web-server").createWebServer({ fork, token: "private", fatal, log, timeout: 100, ...rest, env });
  const ready = server.start();
  children[0].ack();
  return { children, server, ready, env, fork, fatal, log };
}
afterEach(() => vi.useRealTimers());

it("sends the token by message and waits for a deletion to apply", async () => {
  const { children: [child], server, ready, env, fork } = setup();
  await ready;
  expect(fork.mock.calls[0]).not.toContainEqual(expect.objectContaining({ FILOW_DESKTOP_TOKEN: expect.anything() }));
  expect(child.postMessage.mock.calls[0][0].token).toBe("private");
  const done = vi.fn();
  const changed = server.change({ PUBLIC_ORIGIN: null }).then(done);
  await Promise.resolve();
  expect(env).not.toHaveProperty("PUBLIC_ORIGIN");
  expect(child.postMessage.mock.lastCall![0].changes?.PUBLIC_ORIGIN).toBe(null);
  expect(done).not.toHaveBeenCalled();
  child.ack();
  await changed;
});

it("strips QA socket and probe variables in a normal build and passes them by message in a QA build", async () => {
  const normal = setup({
    qa: false,
    qaSocketLog: "leak.log",
    qaProbeOutbound: "example.invalid:80",
    env: { FILOW_QA_SOCKET_LOG: "leak.log", FILOW_QA_PROBE_SERVER_OUTBOUND: "example.invalid:80" },
  });
  await normal.ready;
  expect(normal.fork.mock.calls[0][0]).not.toHaveProperty("FILOW_QA_SOCKET_LOG");
  expect(normal.fork.mock.calls[0][0]).not.toHaveProperty("FILOW_QA_PROBE_SERVER_OUTBOUND");
  expect(normal.children[0].postMessage.mock.calls[0][0]).toMatchObject({ qa: false, qaSocketLog: "", qaProbeOutbound: "" });

  const qaRun = setup({
    qa: true,
    qaSocketLog: "sockets.jsonl",
    qaProbeOutbound: "127.0.0.1:9",
  });
  await qaRun.ready;
  expect(qaRun.children[0].postMessage.mock.calls[0][0]).toMatchObject({ qa: true, qaSocketLog: "sockets.jsonl", qaProbeOutbound: "127.0.0.1:9" });
});

it("kills a silent child and confirms Offline with its replacement", async () => {
  const { children, server, ready, fork, env } = setup();
  await ready;
  const done = vi.fn();
  const changed = server.change({ FILOW_OFFLINE: "1" }).then(done);
  expect(env.FILOW_OFFLINE).toBe("");
  await vi.advanceTimersByTimeAsync(1500);
  expect(children[0].kill).toHaveBeenCalled();
  expect(fork.mock.lastCall).toContainEqual(expect.objectContaining({ FILOW_OFFLINE: "1" }));
  expect(done).not.toHaveBeenCalled();
  children[1].ack();
  await changed;
  expect(env.FILOW_OFFLINE).toBe("1");
});

it("ignores an acknowledgement from a child already stopping", async () => {
  const { server, ready, children } = setup();
  await ready;
  const old = children[0];
  old.kill.mockImplementation(() => true);
  const reported = vi.fn();
  const change = server.change({ FILOW_OFFLINE: "1" }).then(reported);
  await vi.advanceTimersByTimeAsync(150);
  old.ack();
  await vi.advanceTimersByTimeAsync(1);
  expect(reported).not.toHaveBeenCalled();
  old.emit("exit", 1);
  await vi.advanceTimersByTimeAsync(300);
  children[1].ack();
  await change;
});

it("bounds crash restarts, logs exit codes and cancels a restart on quit", async () => {
  const { children, ready, fatal, log } = setup();
  await ready;
  for (let i = 0; i < 4; i++) {
    children[i].emit("exit", 17);
    await vi.advanceTimersByTimeAsync(2000);
    children[i + 1]?.ack();
  }
  expect(children).toHaveLength(4);
  expect(fatal).toHaveBeenCalledTimes(1);
  expect(log.mock.calls.flat().join(" ")).toContain("17");
  const other = setup();
  await other.ready;
  other.children[0].emit("exit", 1);
  other.server.stop();
  await vi.advanceTimersByTimeAsync(5000);
  expect(other.children).toHaveLength(1);
});

it("reloads an app window once the server answers again after a failed load, and ignores non-server failures", async () => {
  const { shouldReloadFailedLoad, reloadOnLoadFailure } = require("./web-server");
  const appUrl = "http://127.0.0.1:4799";

  // Decision checks.
  expect(shouldReloadFailedLoad({ appUrl, errorCode: -102, validatedURL: `${appUrl}/settings`, isMainFrame: true, quitting: false, destroyed: false })).toBe(true);
  expect(shouldReloadFailedLoad({ appUrl, errorCode: -3, validatedURL: `${appUrl}/settings`, isMainFrame: true, quitting: false, destroyed: false })).toBe(false);
  expect(shouldReloadFailedLoad({ appUrl, errorCode: -20, validatedURL: `${appUrl}/settings`, isMainFrame: true, quitting: false, destroyed: false })).toBe(false);
  expect(shouldReloadFailedLoad({ appUrl, errorCode: -102, validatedURL: `${appUrl}/settings`, isMainFrame: false, quitting: false, destroyed: false })).toBe(false);
  expect(shouldReloadFailedLoad({ appUrl, errorCode: -102, validatedURL: "https://example.invalid/page", isMainFrame: true, quitting: false, destroyed: false })).toBe(false);
  expect(shouldReloadFailedLoad({ appUrl, errorCode: -102, validatedURL: `${appUrl}/settings`, isMainFrame: true, quitting: true, destroyed: false })).toBe(false);
  expect(shouldReloadFailedLoad({ appUrl, errorCode: -102, validatedURL: `${appUrl}/settings`, isMainFrame: true, quitting: false, destroyed: true })).toBe(false);

  // Wait-then-reload behavior.
  const webContents = new EventEmitter();
  let destroyed = false;
  let quitting = false;
  let ready!: () => void;
  const waitFor = vi.fn(() => new Promise<void>((r) => { ready = r; }));
  const loadURL = vi.fn(() => Promise.resolve());
  const log = vi.fn();
  const win = { webContents, isDestroyed: () => destroyed, loadURL };
  let clock = 1000;
  reloadOnLoadFailure(win, "main", { appUrl, waitFor, isQuitting: () => quitting, log, now: () => clock });

  // Two failures while the server is restarting share one wait and load the latest URL.
  webContents.emit("did-fail-load", {}, -102, "ERR_CONNECTION_REFUSED", `${appUrl}/settings`, true);
  webContents.emit("did-fail-load", {}, -102, "ERR_CONNECTION_REFUSED", `${appUrl}/tour`, true);
  expect(waitFor).toHaveBeenCalledTimes(1);
  expect(loadURL).not.toHaveBeenCalled();
  ready();
  await Promise.resolve();
  expect(loadURL).toHaveBeenCalledTimes(1);
  expect(loadURL).toHaveBeenCalledWith(`${appUrl}/tour`);

  // A user navigation that succeeds while waiting cancels the pending reload.
  webContents.emit("did-fail-load", {}, -101, "ERR_CONNECTION_RESET", `${appUrl}/settings`, true);
  webContents.emit("did-start-navigation", {}, `${appUrl}/account`, false, true);
  ready();
  await Promise.resolve();
  expect(loadURL).toHaveBeenCalledTimes(1);

  // Bounded to 3 reloads in 60 seconds.
  webContents.emit("did-fail-load", {}, -102, "ERR_CONNECTION_REFUSED", `${appUrl}/a`, true);
  ready();
  await Promise.resolve();
  webContents.emit("did-fail-load", {}, -102, "ERR_CONNECTION_REFUSED", `${appUrl}/b`, true);
  expect(waitFor).toHaveBeenCalledTimes(3);
  expect(loadURL).toHaveBeenCalledTimes(2);

  // After 60 seconds the window can recover again unless quitting or destroyed.
  clock += 61_000;
  quitting = true;
  webContents.emit("did-fail-load", {}, -102, "ERR_CONNECTION_REFUSED", `${appUrl}/c`, true);
  expect(waitFor).toHaveBeenCalledTimes(3);
  quitting = false;
  webContents.emit("did-fail-load", {}, -102, "ERR_CONNECTION_REFUSED", `${appUrl}/c`, true);
  destroyed = true;
  ready();
  await Promise.resolve();
  expect(loadURL).toHaveBeenCalledTimes(2);
});

it("keeps live writes out of desktop process.env outside the synchronizer", () => {
  const dir = path.dirname(require.resolve("./package.json"));
  const writes: string[] = [];
  const sources = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", "."], { cwd: dir, encoding: "utf8" });
  for (const name of sources.split(/\r?\n/).filter(n => /\.[cm]?[jt]sx?$/.test(n) && !n.includes(".test."))) {
    const source = fs.readFileSync(path.join(dir, name), "utf8").replace(/function startServers\(\) \{[\s\S]*?\n\}/,"");
    for (const line of source.split(/\r?\n/)) {
      if (!/delete process\.env|Object\.assign\(process\.env|process\.env(?:\.\w+|\[[^\]]+\])\s*(?:\|\|=|\?\?=|=(?!=))/.test(line)) continue;
      if (name === "main.js" && /isQaBuild\(app\).*delete process.env|privateAppId|58110|isolatedOllamaUrl|!\(nk in process.env\)|Object.entries\(secrets\)|retiredDefault\(key, val\)/.test(line)) continue;
      if (name === "uiohook.js" && line.includes("process.env.UIOHOOK_NAPI_PREBUILD = dir;")) continue;
      writes.push(name + ": " + line.trim());
    }
  }
  expect(writes).toEqual([]);
});

it("runs the entry in an Electron utility process", () => {
  const base = path.resolve("tmp/test");
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, "web-child-"));
  try {
    const env = { ...process.env, APPDATA: dir, LOCALAPPDATA: dir, FILOW_USER_DATA_DIR: dir };
    Reflect.deleteProperty(env, "ELECTRON_RUN_AS_NODE");
    const result = execFileSync(require("electron"), ["--user-data-dir=" + dir, path.resolve("tools/web-child-fixture.cjs")], { env, timeout: 20000, encoding: "utf8" });
    expect(result).toContain("child confirmed");
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
}, 30000);
