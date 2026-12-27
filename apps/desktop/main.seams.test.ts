import { mkdtempSync, readFileSync, rmSync, writeFileSync as writeDisk } from "node:fs";
import { runInNewContext } from "node:vm";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
// Load the candidate's dictionaries when the disposable checkout shares its dependency install.
import { DICTIONARIES, isLang, langFromLocale, t } from "../../packages/core/src/index";
// localai.js reads the setup rules and the card detection from vendor/, a build of these two files
// (npm run build:welcome); vendor/ is not in git, so the fixture hands it the sources themselves.
import * as profileRules from "../../packages/core/src/profile";
import * as hardwareRules from "../../packages/core/src/hardware";

/** Evaluate untouched main.js, with startup held and all effects replaced in-process. */
function fixture(initialEnv: Record<string, string> = {}, { updateFeed = false, childProcess = {} as Record<string, unknown>, lockHeld = false, platform = "win32", qaBuild = false, updates = undefined as boolean | undefined } = {}) {
  // every dictionary key the shell asks for while it runs, literal or computed (mt(k), tx(key), `catalog.${n}`)
  const asked = new Set<string>();
  const recordingT = (key: string, lang: string, vars?: Record<string, string | number>) => { asked.add(key); return t(key, lang as Parameters<typeof t>[1], vars); };
  const env = { ...initialEnv };
  // single instance: the order of profile and lock calls, the app's event handlers, exit and start
  const calls: string[] = [], appHandlers: Record<string, (...args: any[]) => void> = {};
  const appExit = vi.fn(), appQuit = vi.fn(), whenReady = vi.fn(() => ({ then() {} })), processExit = vi.fn((code: number) => { calls.push(`process.exit ${code}`); });
  // windows main.js (and about.js) create, and the ipcMain.handle channels they register
  const windows: any[] = [], ipcHandlers: Record<string, (event: unknown, ...args: unknown[]) => unknown> = {};
  const ipcListeners: Record<string, (event: unknown, ...args: unknown[]) => void> = {};
  class FakeBrowserWindow extends EventEmitter {
    static getAllWindows() { return []; }
    webContents = Object.assign(new EventEmitter(), { send: vi.fn(), setWindowOpenHandler: vi.fn() });
    loaded: unknown[] = [];
    show = vi.fn();
    loadURL = vi.fn();
    setContentProtection() {}
    constructor(public options: unknown) { super(); windows.push(this); }
    loadFile(file: string, options: unknown) { this.loaded.push([file, options]); return Promise.resolve(); }
    setMenuBarVisibility() {} isDestroyed() { return false; } isMinimized() { return false; } focus() {} restore() {} close() {}
  }
  let requestFilter!: (details: { url: string }, cb: (r: unknown) => void) => void;
  const outbound = vi.fn<(...args: any[]) => any>(() => { throw new Error("fake network boundary: no bytes sent"); });
  const menu = vi.fn();
  const quitAndInstall = vi.fn(), updaterLoad = vi.fn(), clearDownloadedCache = vi.fn(async () => {}), httpExecutor = {}, updaterFilter = vi.fn();
  const showItemInFolder = vi.fn();
  const openExternal = vi.fn(async () => {}), checkForUpdates = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => null);
  const registerShortcut = vi.fn(() => true);
  const writeText = vi.fn(), showMessageBox = vi.fn(async () => ({ response: 0 }));
  const updaterHandlers: Record<string, (info: any) => void> = {}, notificationShow = vi.fn();
  const writeFileSync = vi.fn(), renameSync = vi.fn(), appendFileSync = vi.fn(), rmSync = vi.fn(), fsRead = vi.fn((..._args: unknown[]) => "FILOW_OFFLINE=1");
  const modules: Record<string, any> = {
    electron: {
      crashReporter: { start() {} },
      app: { isPackaged: true, once() {}, getPath: (name: string) => {
          if (name === "appData" && env.FILOW_USER_DATA_DIR) throw Error("unexpected roaming lookup");
          return "G:/fake";
        }, setPath: (name: string, value: string) => { calls.push(`setPath ${name} ${value}`); },
        on: (event: string, fn: (...args: any[]) => void) => { appHandlers[event] = fn; }, setAppUserModelId() {},
        requestSingleInstanceLock: () => { calls.push("lock"); return !lockHeld; }, exit: appExit, quit: appQuit,
        whenReady, getLocale: () => "en", getVersion: () => "test", getGPUInfo: async () => ({}), commandLine: { appendSwitch: (...a: string[]) => { calls.push(`switch ${a.join(" ")}`); } } },
      ipcMain: { on: (channel: string, fn: (event: unknown, ...args: unknown[]) => void) => { ipcListeners[channel] = fn; }, handle: (channel: string, fn: (event: unknown, ...args: unknown[]) => unknown) => { ipcHandlers[channel] = fn; } }, BrowserWindow: FakeBrowserWindow,
      session: { defaultSession: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDisplayMediaRequestHandler() {}, webRequest: { onBeforeRequest: (_filter: unknown, cb: typeof requestFilter) => { requestFilter = cb; } } } },
      shell: { openExternal, showItemInFolder }, dialog: { showMessageBox }, clipboard: { writeText }, globalShortcut: { register: registerShortcut, unregisterAll() {} },
      Menu: { buildFromTemplate: (template: unknown) => template, setApplicationMenu: menu },
      Notification: class { static isSupported() { return true; } on() {} show() { notificationShow(); } },
      net: { isOnline: () => true }, nativeTheme: { shouldUseDarkColors: true },
    },
    "node:path": path, "node:url": { pathToFileURL },
    "node:fs": { readFileSync: fsRead, appendFileSync, existsSync: (file: string) => updateFeed && String(file).endsWith("app-update.yml"), mkdirSync() {}, rmSync, writeFileSync, renameSync },
    "node:os": { homedir: () => "G:/fake", cpus: () => [{ model: "fake" }], totalmem: () => 0, release: () => "fake", networkInterfaces: () => ({}) },
    "node:http": { get: () => { const req = new EventEmitter(); queueMicrotask(() => req.emit("error", new Error("Ollama absent"))); return req; } },
    "node:https": { get: outbound }, "node:crypto": {}, "node:net": {}, "node:child_process": childProcess,
    "node:worker_threads": {}, "node:events": EventEmitter,
    "./day-by-day-store": { startDailyRetention: () => ({ stop() {} }) },
    "./day-by-day": { wireDaily() {} },
    "./page-permissions": { createPagePermissions: () => ({}) },
    "./ports": { takenPorts: async () => [] },
    "./self-test": { prepare: () => null },
    "./update-rollback": { cachedInstaller: () => "", createRollback: () => ({ previous: () => "", started: () => "", good() {}, closedEarly() {}, keep: async () => false, goBack: async () => false }) },
    "./assistants.js": { createAssistants: () => ({ apply() {}, offlineChanged() {}, stop() {} }) },
    "./account": { createAccount: () => ({}), buildAccountOrigin: () => "", signalledFetch: () => outbound },
    "./tour": createRequire(import.meta.url)("./tour.js"),
    "./prompter-actions": createRequire(import.meta.url)("./prompter-actions.js"),
    "./setup-downloads": createRequire(import.meta.url)("./setup-downloads.js"),
    "./stt-download": { idleTimeout: () => ({ stop() {} }), retryDownload: (operation: () => unknown) => operation() },
    "./integrity": { sha256File: async () => "" },
    "./vendor/i18n": { t: recordingT, isLang, langFromLocale }, "./vendor/profile": profileRules, "./vendor/hardware": hardwareRules, "./slideshow": {},
    // the real sender rule, so the window buttons and welcome IPC are checked as in the app
    "./ui-preferences": {
      trustedUiSender: createRequire(import.meta.url)("./ui-preferences.js").trustedUiSender,
      createUiPreferences: () => ({ get: () => ({}), update: async () => ({ ok: true }), complete: async () => ({ ok: true }), migrateLegacy: async () => ({ ok: true }), subscribe: () => () => {}, refresh() {} }),
      createWelcomeController: () => ({ show: async () => {}, finish: async () => ({ ok: true }) }),
    },
    "./window-controls": createRequire(import.meta.url)("./window-controls.js"),
    "./ollama-runtime": createRequire(import.meta.url)("./ollama-runtime.js"),
    "./local-ownership": { ownership: () => ({ beginRuntime() {}, completeRuntime() {} }) },
    "./package.json": { updates, sourceSha: "0123456789abcdef0123456789abcdef01234567" }, // what CI writes into the packed package.json
    "./qa.js": { blockTestModelPort() {}, isQaBuild: (app: { isPackaged: boolean }) => qaBuild || !app.isPackaged }, // a packaged build, without the QA marker unless qaBuild
    "./points-window": { createFloatingWindow() {}, createPointsWindow: () => ({ isOpen: () => false, owns: () => false, webContents: () => null, reload() {}, set() {}, hide() {}, show() {} }) },
  };
  // Real downloader orchestration, absent installation/model, fake disk and network.
  for (const name of ["web-server", "global-input", "qa-headless", "model-files", "download", "model-roles", "stt", "localai", "rename-retry", "diag", "lan-rank", "s1-runtime", "welcome-setup", "single-instance", "about", "proxy-guard"]) {
    const module = { exports: {} };
    runInNewContext(readFileSync(new URL(`./${name}.js`, import.meta.url), "utf8"), {
      require: (id: string) => { if (!(id in modules)) throw new Error(`unexpected dependency: ${id}`); return modules[id]; },
      module, process: { env, platform }, URL, setTimeout, clearTimeout, AbortController, __dirname: "G:/fake",
    });
    modules[`./${name}`] = module.exports;
  }
  // the pure tunnel rules, as main.js asks for them
  modules["./tunnels.js"] = createRequire(import.meta.url)("./tunnels.js");
  // the shared updater policy and install recheck guard
  modules["./updater-policy.js"] = createRequire(import.meta.url)("./updater-policy.js");
  // the old seeded model ids loadEnv reads as unset
  modules["./env-defaults.js"] = createRequire(import.meta.url)("./env-defaults.js");
  modules["./dictation-core"] = createRequire(import.meta.url)("./dictation-core.js");
  const api = runInNewContext(readFileSync(new URL("./main.js", import.meta.url), "utf8") + `
    ;({ launchFirstRun: async fail => {
        // Keep main(), its dialogs and the setup choice live. Stub OS, server and profile effects.
        settings.welcomeCompleted = true; freeLlmSettings = { apply() {} };
        killStaleTunnels = installCsp = seed = loadEnv = loadSecrets = loadSettings = startServers = () => {};
        showSplash = async () => {}; closeSplash = splashStatus = startSlideShowWatch = startOkFilow = () => {};
        waitFor = async () => {}; failStartup = fail;
        setTimeout = (fn, delay) => { if (delay !== STARTUP_WATCHDOG_MS) fn(); };
        await main();
      },
       interceptSetupTransfer: hooks => {
         sttDownload = hooks.speech;
         sttStatus = () => ({ model: "missing" });
         s1Runtime = () => ({ fetchModel: hooks.cleanup });
         models = () => ({ cancel: hooks.cancel });
         startOllamaInstall = async () => { localAiState = { state: "ready" }; };
       },
       resumeSetup, modelDownloads, registerPptManifest, migrateLegacyProfile, serverHost, firewallStatus, applyOffline, loadSettings, wireScreenSense, loadEnv, aliasLegacyEnv, sttDownload, sttDownloadForTalk, sttStatus, startOllamaInstall, localAiStatus: () => localAiState, reportProblem, openAbout: view => about().open(view), checkForUpdates,
       startupOffline: () => applyOffline(null), tunnels, stopTunnels, setRemoteShare, linkForPairing, dropInstallerChoices, setLog: text => { lastTakeLog = text; },
       setTakeLive, loadUpdater, installUpdate, setUpdateState, setMainWin: (win, shown = false) => { mainWin = win; mainWasShown = shown; }, setLang: lang => { settings.lang = lang; },
       guardNavigation, endTakeWithPage, APP_URL, publicSession: () => currentSession, setSlideShowRunning: running => { slideShow = { ...slideShow, running }; },
       setTrackingSession: session => { sttSession = session; }, setOkFilow: value => { okFilow = value; },
       offerLocalAi, welcomeSetup, registerHotkey, permissionFor, copyText: text => clipboard.writeText(text), settings: () => settings, patchSettings: patch => Object.assign(settings, patch),
       onWelcomeReady, welcomeOfferForStep, chooseWelcomeSetup, setWelcomeWin: win => { welcomeWin = win; }, buildMenu, st, initializeUiPreferences,
       setLocalAiHardware: hw => { localAiHardware = Promise.resolve(hw); } });`, {
    require: (id: string) => {
      if (id.endsWith("electron-updater.js")) { updaterLoad(); return { autoUpdater: { on(event: string, fn: (info: any) => void) { updaterHandlers[event] = fn; }, checkForUpdates, quitAndInstall, httpExecutor, netSession: { webRequest: { onBeforeRequest: updaterFilter } }, downloadedUpdateHelper: { clear: clearDownloadedCache } } }; }
      if (!(id in modules)) throw new Error(`unexpected dependency: ${id}`);
      return modules[id];
    },
    __dirname: "G:/fake", process: { env, platform, execPath: "D:/private/Filow.exe", arch: "x64", resourcesPath: "G:/fake", versions: {}, on() {}, exit: processExit },
    URL, URLSearchParams, performance, fetch: outbound, AbortSignal, console, setTimeout, clearTimeout, setInterval: () => ({ unref() {} }), clearInterval, AbortController,
  });
  return { api, env, menu, showItemInFolder, quitAndInstall, updaterLoad, clearDownloadedCache, httpExecutor, updaterFilter, registerShortcut, outbound, openExternal, checkForUpdates, writeText, showMessageBox, updaterHandlers, notificationShow, writeFileSync, renameSync, appendFileSync, rmSync, fsReads: fsRead,
    calls, appHandlers, appExit, appQuit, processExit, whenReady, windows, asked, catalog: Object.keys(modules["./localai"].CATALOG),
    ipc: async (channel: string, win: { webContents: unknown }, ...args: unknown[]) => ipcHandlers[channel]({ sender: win.webContents }, ...args),
    ipcHandlers, ipcListeners,
    blocked: (url: string) => { let result: any; requestFilter({ url }, r => { result = r; }); return result.cancel === true; } };
}

describe("Step 4 desktop offline seams", () => {
  it("process-level offline blocks new renderer cloud requests and update checks", async () => {
    // with an update feed, or the check stops at "not an installed app" before it looks at offline
    const f = fixture({ FILOW_OFFLINE: "1" }, { updateFeed: true }); await f.api.startupOffline();
    expect(f.blocked("https://cloud.invalid/upload")).toBe(true);
    expect(f.blocked("http://127.0.0.1:4747/api/decide")).toBe(false);
    await f.api.checkForUpdates({ manual: true }); expect(f.checkForUpdates).not.toHaveBeenCalled();
  });
  it("an installed app that is online does ask the update feed", async () => {
    const f = fixture({}, { updateFeed: true });
    await f.api.checkForUpdates({ manual: true }); expect(f.checkForUpdates).toHaveBeenCalledOnce();
  });
  // Contract: ARCHITECTURE.md §6.10 FILOW_OFFLINE; main.js loads profile .env for app configuration.
  it("profile env offline must survive desktop startup", async () => {
    const f = fixture(); f.api.loadEnv("G:/fake/.env");
    expect(f.env.FILOW_OFFLINE).toBe("1");
    // Startup reads the loaded/aliased env; explicit menu toggles still pass a boolean.
    await f.api.startupOffline();
    expect(f.env.FILOW_OFFLINE, "startup must retain FILOW_OFFLINE=1 loaded from profile").toBe("1");
    expect(f.blocked("https://cloud.invalid/upload")).toBe(true);
  });
  it("legacy offline env survives startup and explicit toggles can disable it", async () => {
    const f = fixture({ INTELLIPROMPTER_OFFLINE: "1" }); f.api.aliasLegacyEnv(); await f.api.startupOffline();
    expect(f.env.FILOW_OFFLINE).toBe("1");
    await f.api.applyOffline(null, false);
    expect(f.env.FILOW_OFFLINE).toBe("");
    expect(f.blocked("https://cloud.invalid/upload")).toBe(false);
  });
  // Contract: main.js offline menu: "no outbound requests"; ARCHITECTURE.md §6.10.
  it("enabling offline must stop an already running public tunnel", async () => {
    const f = fixture(); const kill = vi.fn();
    f.api.tunnels.procs.push({ kill }); f.api.tunnels.web = "https://fake.trycloudflare.com";
    await f.api.applyOffline(null, true);
    expect(kill, "offline transition must stop existing cloudflared transport").toHaveBeenCalledOnce();
    expect(f.api.tunnels.procs).toHaveLength(0);
    expect(f.api.tunnels.web).toBe("");
    expect(f.api.tunnels.state).toBe("off");
  });
  it("offline stops OK Filow's running work and blocks requests before the web server has answered", async () => {
    const f = fixture(); const seen: boolean[] = []; const sent: unknown[][] = [];
    await f.api.applyOffline(null, false);
    f.api.setOkFilow({ offlineChanged: () => seen.push(f.blocked("https://api.example.com/x")), status: () => ({}) });
    const win = { webContents: { send: (...a: unknown[]) => sent.push(a) }, isDestroyed: () => false };
    f.api.buildMenu = () => {};
    const done = f.api.applyOffline(win, true);
    expect(seen, "stopped at once, with requests already blocked").toEqual([true]);
    expect(sent).toEqual([["offline", true]]);
    await done;
    await f.api.applyOffline(win, false);
    expect(seen).toEqual([true, false]);
    expect(sent.at(-1)).toEqual(["offline", false]);
  });
  // The choice in the menu holds until the user changes it, so the next start reads it before anything asks the network.
  const offlineItem = (f: ReturnType<typeof fixture>) => f.menu.mock.calls.at(-1)![0].flatMap((m: any) => m.submenu ?? []).find((i: any) => i.label === t("menu.offline", "en"));
  const savedOffline = (f: ReturnType<typeof fixture>) => f.writeFileSync.mock.calls.filter(([file]) => String(file).includes("settings.json")).map(([, text]) => JSON.parse(String(text)).offline);
  const menuWin = () => ({ webContents: Object.assign(new EventEmitter(), { send() {} }), isDestroyed: () => false });
  it("the menu saves Offline, at once when it goes on and after the server when it goes off", async () => {
    const f = fixture(); f.api.setLang("en"); f.api.buildMenu(menuWin());
    const on = offlineItem(f).click({ checked: true });
    expect(savedOffline(f), "saved before anything can fail").toEqual([true]);
    await on;
    const off = offlineItem(f).click({ checked: false });
    expect(savedOffline(f), "not before the server followed").toEqual([true]);
    await off;
    expect(savedOffline(f)).toEqual([true, false]);
  });
  it("a full disk does not keep Offline from going on", async () => {
    const f = fixture(); f.api.setLang("en"); f.api.buildMenu(menuWin());
    f.writeFileSync.mockImplementation(() => { throw new Error("ENOSPC"); });
    await offlineItem(f).click({ checked: true });
    expect(f.env.FILOW_OFFLINE).toBe("1");
    expect(f.blocked("https://cloud.invalid/upload")).toBe(true);
    expect(f.api.settings().offline, "the next save writes it").toBe(true);
  });
  it("a saved Offline holds from the moment the settings load", async () => {
    const f = fixture({}, { updateFeed: true }); f.fsReads.mockReturnValue(JSON.stringify({ offline: true, remoteShareChosen: true }));
    f.api.loadSettings();
    expect(f.env.FILOW_OFFLINE, "the servers start with it").toBe("1");
    await f.api.checkForUpdates({ manual: true }); expect(f.checkForUpdates, "before the main window is there").not.toHaveBeenCalled();
    await f.api.startupOffline();
    expect(f.blocked("https://cloud.invalid/upload")).toBe(true);
  });
  it("listens to the update's progress: without a listener electron-updater does not look at the cancel token", async () => {
    const f = fixture({}, { updateFeed: true }); await f.api.checkForUpdates({ manual: true });
    expect(f.updaterHandlers).toHaveProperty("download-progress");
  });
  it.each(["goes online again", "presses Stop"])("a setup step that cannot be interrupted does not hold up Offline (the user %s)", async then => {
    const f = fixture(); f.api.setLang("en"); const frame = { url: f.api.APP_URL };
    const win = { webContents: { mainFrame: frame, isDestroyed: () => false, send: vi.fn(), getURL: () => f.api.APP_URL }, isDestroyed: () => false };
    const event = { sender: win.webContents, senderFrame: frame };
    f.api.setMainWin(win); f.api.wireScreenSense(); f.api.buildMenu(win);
    let finish!: () => void; // an installer that runs to its end
    const transfer = vi.fn(() => new Promise<void>(done => { finish = done; }));
    f.api.interceptSetupTransfer({ cancel: vi.fn(), speech: transfer, cleanup: transfer });
    f.api.patchSettings({ setupQueue: { items: [{ name: "nemotron-streaming", bytes: 10 }], checked: true, next: 0 } });
    const running = f.api.resumeSetup();
    await vi.waitFor(() => expect(transfer).toHaveBeenCalledOnce());
    const first = finish;
    await offlineItem(f).click({ checked: true }); await running;
    expect(f.ipcHandlers["setup:status"](event)).toMatchObject({ errorKey: "offline.downloadDisabled" });
    if (then === "presses Stop") {
      await f.ipcHandlers["setup:cancel"](event); first(); await new Promise(r => setTimeout(r, 0));
      expect(f.api.settings().setupQueue).toBeUndefined();
      expect(f.ipcHandlers["setup:status"](event)).toBeNull();
    } else {
      await offlineItem(f).click({ checked: false });
      await vi.waitFor(() => expect(transfer).toHaveBeenCalledTimes(2));
      first(); await new Promise(r => setTimeout(r, 0));
      expect(f.ipcHandlers["setup:status"](event), "the old step's end changes nothing").not.toMatchObject({ failed: true });
    }
  });
  it("offline stops every download that runs, and only then", async () => {
    const f = fixture(); const signals = ["speech", "voice", "ollama-installer"].map(id => f.api.modelDownloads.begin(id));
    await f.api.applyOffline(null, false);
    expect(signals.map((s: AbortSignal) => s.aborted)).toEqual([false, false, false]);
    f.api.setOkFilow({ offlineChanged: () => { throw new Error("panel gone"); }, status: () => ({}) });
    await f.api.applyOffline(null, true);
    expect(signals.map((s: AbortSignal) => s.aborted), "also when another part fails to follow").toEqual([true, true, true]);
  });
  it.each(["running", "still being asked for"])("offline stops an app update whose download is %s", async when => {
    const f = fixture({}, { updateFeed: true }); const cancel = vi.fn(); let answer!: (v: unknown) => void;
    f.checkForUpdates.mockImplementation(() => new Promise(r => { answer = r; }));
    const checking = f.api.checkForUpdates({ manual: true });
    const found = { updateInfo: { version: "9.9.9" }, cancellationToken: { cancel }, downloadPromise: Promise.reject(new Error("cancelled")) };
    if (when === "running") { answer(found); await checking; expect(cancel).not.toHaveBeenCalled(); }
    await f.api.applyOffline(null, true);
    if (when !== "running") { answer(found); await checking; }
    expect(cancel).toHaveBeenCalledOnce();
  });
  it("offline pauses a first setup, and it goes on when Filow is online again", async () => {
    const f = fixture(); f.api.setLang("en"); const frame = { url: f.api.APP_URL };
    const win = { webContents: { mainFrame: frame, isDestroyed: () => false, send: vi.fn(), getURL: () => f.api.APP_URL }, isDestroyed: () => false };
    f.api.setMainWin(win); f.api.wireScreenSense(); f.api.buildMenu(win);
    const stopped: boolean[] = [];
    const transfer = vi.fn(() => new Promise<void>(done => { const s = f.api.modelDownloads.begin("speech"); s.addEventListener("abort", () => { stopped.push(true); done(); }); }));
    f.api.interceptSetupTransfer({ cancel: vi.fn(), speech: transfer, cleanup: transfer });
    f.api.patchSettings({ setupQueue: { items: [{ name: "nemotron-streaming", bytes: 10 }], checked: true, next: 0 } });
    const running = f.api.resumeSetup();
    await vi.waitFor(() => expect(transfer).toHaveBeenCalledOnce());
    await offlineItem(f).click({ checked: true }); await running;
    expect(stopped).toEqual([true]);
    expect(f.api.settings().setupQueue.items, "the list is kept").toHaveLength(1);
    expect(f.ipcHandlers["setup:status"]({ sender: win.webContents, senderFrame: frame })).toMatchObject({ failed: true, errorKey: "offline.downloadDisabled" });
    await f.api.resumeSetup();
    expect(transfer, "not while offline").toHaveBeenCalledOnce();
    await offlineItem(f).click({ checked: false });
    await vi.waitFor(() => expect(transfer, "goes on by itself").toHaveBeenCalledTimes(2));
  });
  it.each([[{ offline: false }, "1", "1"], [{ offline: false }, "", ""], [{}, "", ""], [{ offline: "yes" }, "", ""]])("saved %o with FILOW_OFFLINE=%s starts as %s", (saved, env, want) => {
    const f = fixture({ FILOW_OFFLINE: env }); f.fsReads.mockReturnValue(JSON.stringify({ ...saved, remoteShareChosen: true }));
    f.api.loadSettings();
    expect(f.env.FILOW_OFFLINE).toBe(want);
  });
  it("offline reaches the server and the public link also when the window is gone or a stop fails", async () => {
    const f = fixture(); const kill = vi.fn();
    f.api.tunnels.procs.push({ kill }); f.api.tunnels.web = "https://fake.trycloudflare.com";
    f.api.setOkFilow({ offlineChanged: () => { throw new Error("window gone"); }, status: () => ({}) });
    const gone = { isDestroyed: () => true, get webContents(): never { throw new TypeError("Object has been destroyed"); } };
    await f.api.applyOffline(gone, true);
    expect(f.env.FILOW_OFFLINE).toBe("1");
    expect(kill).toHaveBeenCalledOnce();
    expect(f.api.tunnels.web).toBe("");
  });
  // taskkill takes up to a second per process and the main process also serves the pages: a start whose
  // public link failed froze for about 2.5 s while it waited for two of them (measured on the package).
  it("stopping a tunnel while the app runs does not wait for taskkill; at quit it does", () => {
    const execFile = vi.fn(), execFileSync = vi.fn();
    const f = fixture({}, { childProcess: { execFile, execFileSync } });
    f.api.tunnels.procs.push({ pid: 4321, kill: vi.fn() }, { pid: 4322, kill: vi.fn() });
    f.api.stopTunnels();
    expect(execFileSync).not.toHaveBeenCalled();
    expect(execFile).toHaveBeenCalledTimes(2);
    expect(execFile.mock.calls[0].slice(0, 2)).toEqual(["taskkill", ["/PID", "4321", "/T", "/F"]]);
    expect(f.api.tunnels.procs).toHaveLength(0);
    f.api.tunnels.procs.push({ pid: 4323, kill: vi.fn() });
    f.api.stopTunnels({ wait: true });
    expect(execFileSync).toHaveBeenCalledTimes(1);
    expect(execFileSync.mock.calls[0].slice(0, 2)).toEqual(["taskkill", ["/PID", "4323", "/T", "/F"]]);
  });
  it("a public link start with cloudflared already there logs \"connecting\" once", async () => {
    const execFileSync = vi.fn((cmd: string) => (cmd === "where" ? "G:/bin/cloudflared.exe\r\n" : ""));
    const spawn = vi.fn(() => { throw new Error("no tunnels in tests"); });
    const f = fixture({}, { childProcess: { execFile: vi.fn(), execFileSync, spawn } });
    await f.api.setRemoteShare({ reload() {} }, true);
    const lines = f.appendFileSync.mock.calls.map((c: unknown[]) => String(c[1])).filter((l: string) => l.includes("public link:"));
    expect(lines.map((l: string) => l.replace(/^\S+ /, "").trim())).toEqual(["public link: connecting", "public link: error no tunnels in tests"]);
  });
  // Contract: main.js offline menu: "no outbound requests" (includes main-process setup downloads).
  it("offline must block the desktop STT model downloader", async () => {
    const f = fixture({ FILOW_OFFLINE: "1" }); await f.api.sttDownload();
    expect(f.outbound, "offline must not enter the network model downloader").not.toHaveBeenCalled();
    expect(f.api.sttStatus()).toMatchObject({ model: "error", error: t("offline.downloadDisabled", "en") });
  });
  it("talk after a failed install reports the error until the user retries", async () => {
    const f = fixture();
    await f.api.sttDownload();
    const attempted = f.outbound.mock.calls.length;
    expect(attempted).toBeGreaterThan(0);
    expect(() => f.api.sttDownloadForTalk()).toThrow(t("speech.downloadFailed", "en"));
    expect(f.outbound).toHaveBeenCalledTimes(attempted);
    await f.api.sttDownload();
    expect(f.outbound.mock.calls.length).toBeGreaterThan(attempted);
  });
  // Contract: main.js offline menu: "no outbound requests" (includes main-process setup downloads).
  it("offline must block the Ollama installer downloader", async () => {
    const f = fixture({ FILOW_OFFLINE: "1" }); await f.api.startOllamaInstall();
    expect(f.outbound, "offline must not enter the network installer").not.toHaveBeenCalled();
    expect(f.api.localAiStatus()).toMatchObject({ state: "error", error: t("offline.downloadDisabled", "en") });
  });
  // Contract: "Report a problem" sends nothing by itself (docs/PRIVACY.md): online or offline it opens the
  // local report window. The report leaves only when the user presses "Open an issue on GitHub" there.
  it.each([{}, { FILOW_OFFLINE: "1" }])("a report opens the local report window and no browser (env %o)", async (env) => {
    const f = fixture(env); f.api.setLog("synthetic private take log");
    f.api.reportProblem();
    expect(f.openExternal, "no report text may leave through a browser URL").not.toHaveBeenCalled();
    expect(f.windows).toHaveLength(1);
    expect(f.windows[0].loaded).toEqual([[path.join("G:/fake", "about.html"), { hash: "report" }]]);
    const r = await f.ipc("report:data", f.windows[0]);
    expect(r.preview).toContain("synthetic private take log");
    expect(f.writeText).not.toHaveBeenCalled();
  });
  it("the report masks a live public link and keys before the user sees or saves it", async () => {
    const f = fixture({});
    // the key is built from pieces so no key-shaped string sits in a tracked file (SUP-05 scans them)
    f.api.setLog("phone joined via https://drives-pulling-agrees-ambassador.trycloudflare.com/s/1 with sk-or-v1-" + "0123456789abcdef".repeat(2));
    f.api.reportProblem();
    const { preview } = await f.ipc("report:data", f.windows[0]);
    expect(preview).toContain("phone joined via <public link> with <key>");
    expect(preview).not.toMatch(/trycloudflare|sk-or-v1-0123/);
    await f.ipc("report:copy", f.windows[0], "my words");
    expect(String(f.writeText.mock.calls[0][0])).toMatch(/my words[\s\S]*<public link>/);
  });
  it("the GitHub issue button hands the browser one https link holding the masked report, nothing more", async () => {
    const f = fixture({});
    f.api.setLog("phone joined via https://drives-pulling-agrees-ambassador.trycloudflare.com/s/1 with sk-or-v1-" + "0123456789abcdef".repeat(2));
    f.api.reportProblem();
    await f.ipc("report:data", f.windows[0]);
    expect(f.openExternal).not.toHaveBeenCalled();
    expect(await f.ipc("report:issue", f.windows[0], "my words")).toMatchObject({ opened: true });
    expect(f.openExternal).toHaveBeenCalledOnce();
    const url = new URL(String(f.openExternal.mock.calls[0][0]));
    expect(url.origin + url.pathname).toBe("https://github.com/stefandsl/filow/issues/new");
    expect(url.href.length).toBeLessThanOrEqual(6000);
    const body = url.searchParams.get("body") || "";
    expect(body).toMatch(/my words[\s\S]*phone joined via <public link> with <key>/);
    expect(decodeURIComponent(url.href)).not.toMatch(/trycloudflare|sk-or-v1-0123/);
  });
  it("outside a QA build nothing can point the issue button at another page", async () => {
    const f = fixture({ FILOW_QA_ISSUE_PAGE: "http://127.0.0.1:9/elsewhere" });
    f.api.reportProblem();
    await f.ipc("report:issue", f.windows[0], "");
    expect(String(f.openExternal.mock.calls[0][0])).toMatch(/^https:\/\/github\.com\/stefandsl\/filow\/issues\/new\?/);
  });
  it("About carries the commit the build was made from, from sourceSha in package.json", async () => {
    const f = fixture({}); f.api.openAbout("about");
    const data: any = await f.ipc("about:data", f.windows[0]);
    expect(data.info.build).toBe("0123456789abcdef0123456789abcdef01234567");
    expect(data.buildLabel).toContain("0123456");
    expect(data.buildLabel).not.toContain("01234567");
  });
  it("answers the report channels only for its own window", async () => {
    const f = fixture({}); f.api.reportProblem();
    await expect(f.ipc("report:data", { webContents: {} })).rejects.toThrow("Denied");
  });
  it("the menu and Settings open one About and privacy window, reused for the report", () => {
    const f = fixture({});
    f.api.openAbout("about"); f.api.reportProblem();
    expect(f.windows).toHaveLength(1);
    expect(f.windows[0].loaded).toEqual([[path.join("G:/fake", "about.html"), { hash: "about" }]]);
    expect(f.windows[0].webContents.send).toHaveBeenCalledWith("about:view", "report");
  });
});

describe("N-02 LAN pairing on first use and upgrade", () => {
  const profiles = [
    ["new", undefined],
    ["empty settings", {}],
    ["no sharing flags", { editorZoom: 1.25 }],
    ["old automatic on", { remoteShare: true, remoteShareChosen: true, editorZoom: 1.25 }],
    ["old explicit off", { remoteShare: false, remoteShareChosen: true, editorZoom: 1.25 }],
  ] as const;

  describe.each([true, false])("cloudflared installed = %s", installed => {
    it.each(profiles)("%s: open, close and reopen across two launches", async (_name, profile) => {
      const files = new Map<string, string>([["script.md", "# Existing talk\r\n\r\nSlide one\r\n"]]);
      if (profile) files.set("settings.json", JSON.stringify(profile));
      const script = files.get("script.md");
      for (let launch = 1; launch <= 2; launch++) {
        const spawn = vi.fn(() => { throw new Error("fixture refused tunnel launch"); });
        const execFileSync = vi.fn(() => installed ? "G:/fixture/cloudflared.exe" : "");
        const f = fixture({}, { updateFeed: true, childProcess: { spawn, execFileSync } });
        f.fsReads.mockImplementation(file => {
          const contents = files.get(path.basename(String(file)));
          if (contents === undefined) throw new Error("file absent");
          return contents;
        });
        f.writeFileSync.mockImplementation((file, contents) => files.set(path.basename(String(file)), String(contents)));
        f.renameSync.mockImplementation((from, to) => {
          const key = path.basename(String(from));
          files.set(path.basename(String(to)), files.get(key)!);
          files.delete(key);
        });
        f.api.loadSettings();
        const frame = { url: f.api.APP_URL };
        const win = { webContents: { mainFrame: frame, isDestroyed: () => false, send: vi.fn() }, isDestroyed: () => false, reload: vi.fn() };
        f.api.setMainWin(win);
        f.api.wireScreenSense();
        const event = { sender: win.webContents, senderFrame: frame };
        for (let open = 0; open < 2; open++) {
          // Old renderers announce every open. Exercise the registered listener if this shell still has it.
          f.ipcListeners["remote:pairing"]?.(event);
          await new Promise(resolve => setTimeout(resolve, 0));
          expect.soft(spawn, "tunnel process launches").not.toHaveBeenCalled();
          expect.soft(f.outbound, "cloudflared download attempts").not.toHaveBeenCalled();
          expect.soft(await f.ipcHandlers["remote:status"](event)).toMatchObject({ state: "off", url: "", session: "", wanted: false });
        }
        expect(files.get("script.md")).toBe(script);
        if (profile && "editorZoom" in profile) {
          expect(f.api.settings().editorZoom).toBe(profile.editorZoom);
          expect(JSON.parse(files.get("settings.json")!).editorZoom).toBe(profile.editorZoom);
        }
      }
    });
  });

  it("contacts an available update feed only on an explicit check", async () => {
    const f = fixture({}, { updateFeed: true });
    // The parent startup timer invokes this entry point after eight seconds with no user action.
    await f.api.checkForUpdates();
    expect.soft(f.checkForUpdates, "automatic startup feed requests").not.toHaveBeenCalled();
    f.checkForUpdates.mockClear();
    await f.api.checkForUpdates({ manual: true });
    expect(f.checkForUpdates).toHaveBeenCalledOnce();
  });
});

it("retains a renderer relay identity only in the live main process, scoped to the same server", () => {
  const f = fixture();
  const frame = { url: f.api.APP_URL };
  const win = { webContents: { mainFrame: frame, isDestroyed: () => false }, isDestroyed: () => false };
  f.api.setMainWin(win);
  f.api.wireScreenSense();
  const event = { sender: win.webContents, senderFrame: frame };
  const url = "http://relay.example.test";
  const credentials = { id: "test-id", engineToken: "test-only" };
  const read = () => f.ipcHandlers["session:resume"](event, url);
  expect(read()).toBeNull();
  f.ipcHandlers["session:remember"](event, url, credentials);
  expect(read()).toEqual(credentials);
  expect(f.ipcHandlers["session:resume"](event, url + "/other")).toBeNull();
  f.ipcListeners["session:report"](event, { id: credentials.id, code: "test-code" });
  expect(f.api.publicSession()).toEqual({ id: credentials.id, code: "test-code" });
  expect(() => f.ipcHandlers["session:resume"]({ sender: {}, senderFrame: frame }, url)).toThrow();
});

describe("N-02 public link consent and lifetime", () => {
  function sharing(installed = true) {
    const children: Array<EventEmitter & { stdout: EventEmitter; stderr: EventEmitter; kill: ReturnType<typeof vi.fn> }> = [];
    const spawn = vi.fn(() => {
      const p = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: vi.fn() });
      children.push(p);
      return p;
    });
    const f = fixture({}, { childProcess: { spawn, execFileSync: () => installed ? "G:/fixture/cloudflared.exe" : "" } });
    const frame = { url: f.api.APP_URL };
    const win = { webContents: { mainFrame: frame, isDestroyed: () => false, send: vi.fn() }, isDestroyed: () => false, reload: vi.fn() };
    const event = { sender: win.webContents, senderFrame: frame };
    f.api.setMainWin(win);
    f.api.wireScreenSense();
    f.api.buildMenu(win);
    const menuItem = () => f.menu.mock.calls.at(-1)![0][0].submenu.find((item: { type?: string; label?: string }) =>
      item.type === "checkbox" && item.label?.startsWith("Public link"));
    const toggle = (source: "panel" | "menu", on: boolean) => {
      if (source === "panel") f.ipcListeners["remote:set"](event, on);
      else menuItem().click({ checked: on });
    };
    const status = () => f.ipcHandlers["remote:status"](event);
    const ready = () => children.forEach((p, i) => p.stdout.emit("data", "https://fixture-" + i + ".trycloudflare.com"));
    return { ...f, win, toggle, status, ready, children };
  }
  const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));

  describe.each(["panel", "menu"] as const)("%s", source => {
    it.each([true, false])("discloses the public route and honors decline (installed %s)", async installed => {
      const f = sharing(installed);
      f.showMessageBox.mockResolvedValue({ response: 1 });
      f.toggle(source, true);
      await tick();
      const notice = (f.showMessageBox.mock.calls as unknown[][])[0]?.at(-1) as { detail?: string; defaultId?: number; cancelId?: number } | undefined;
      const detail = notice?.detail ?? "";
      for (const field of [/Cloudflare/i, /anyone/i, /script/i, /transcript/i, /slide/i, /approv/i, /turn off|stop/i]) expect.soft(detail).toMatch(field);
      expect.soft(notice?.defaultId).toBe(1);
      expect.soft(notice?.cancelId).toBe(1);
      expect.soft(f.children).toHaveLength(0);
      expect(f.outbound).not.toHaveBeenCalled();
      // Release the fixture timers even on the defective parent.
      for (const p of f.children) p.emit("exit", 0);
      await tick();
      expect(f.status()).toMatchObject({ wanted: false, url: "", session: "" });
    });
  });

  it.each(["connecting", "active"] as const)("revokes both %s transports, ignoring their late URLs", async phase => {
    const f = sharing();
    f.toggle("menu", true);
    await tick();
    expect(f.children).toHaveLength(2);
    if (phase === "active") {
      f.ready();
      await tick();
      expect(f.status()).toMatchObject({ state: "on", url: "https://fixture-0.trycloudflare.com", session: "https://fixture-1.trycloudflare.com" });
    }
    f.toggle("panel", false);
    f.ready();
    await tick();
    expect.soft(f.status()).toMatchObject({ state: "off", url: "", session: "", wanted: false });
    for (const p of f.children) expect.soft(p.kill).toHaveBeenCalledOnce();
    expect(f.win.reload, "keep the existing LAN session and its paired phone").not.toHaveBeenCalled();
  });

  it("returns to the LAN when a published relay exits and a fresh grant can start again", async () => {
    const f = sharing();
    f.toggle("panel", true);
    await tick();
    f.ready();
    await tick();
    f.children[1].emit("exit", 17);
    await tick();
    expect(f.status()).toMatchObject({ state: "error", url: "", session: "", wanted: false });
    expect(f.children[0].kill).toHaveBeenCalledOnce();
    f.toggle("menu", true);
    await tick();
    f.ready();
    await tick();
    expect(f.status()).toMatchObject({ state: "on", url: "https://fixture-2.trycloudflare.com", session: "https://fixture-3.trycloudflare.com" });
    f.toggle("menu", false);
  });

  it("ignores a download confirmation that arrives after revocation", async () => {
    const f = sharing(false);
    let confirm: ((value: { response: number }) => void) | undefined;
    f.showMessageBox.mockResolvedValueOnce({ response: 0 }).mockImplementationOnce(() => new Promise(resolve => { confirm = resolve; }));
    f.toggle("panel", true);
    await tick();
    expect(confirm).toBeDefined();
    f.toggle("menu", false);
    confirm!({ response: 0 });
    await tick();
    expect(f.outbound).not.toHaveBeenCalled();
    expect(f.status()).toMatchObject({ state: "off", wanted: false });
  });
});

// Easy settings: the Windows installer no longer has a page of model names. A choices file left by an
// older installer is removed without being read, so the app's own first-run setup always decides.
describe("choices from an older installer", () => {
  it("are removed unread", () => {
    const f = fixture();
    f.fsReads.mockClear();
    f.api.dropInstallerChoices();
    expect(f.rmSync.mock.calls.map((c: unknown[]) => [String(c[0]).replace(/\\/g, "/").split("/").pop(), c[1]])).toEqual([["install-choices.json", { force: true }]]);
    expect(f.fsReads).not.toHaveBeenCalled();
  });
  it("a profile that cannot be written to does not stop the start", () => {
    const f = fixture();
    f.rmSync.mockImplementation(() => { throw new Error("EPERM"); });
    expect(() => f.api.dropInstallerChoices()).not.toThrow();
  });
});

// SIGN-04: an update never interrupts a live session.
describe("update ready during a take", () => {
  const withWindow = () => {
    const f = fixture(), toPage = vi.fn();
    f.api.setMainWin({ isDestroyed: () => false, show() {}, focus() {}, webContents: { send: toPage } });
    f.api.loadUpdater();
    return { ...f, toPage };
  };
  it("raises no dialog and no notification while a take is live", () => {
    const f = withWindow();
    f.api.setTakeLive(true);
    f.updaterHandlers["update-downloaded"]({ version: "9.9.9" });
    expect(f.showMessageBox, "a modal dialog would take the focus mid-talk").not.toHaveBeenCalled();
    expect(f.notificationShow, "a system notification would pop over the slides").not.toHaveBeenCalled();
    // the page still learns the update is ready: it shows its own banner once the take has ended
    expect(f.toPage).toHaveBeenCalledWith("update:status", expect.objectContaining({ status: "downloaded", version: "9.9.9" }));
    f.api.setTakeLive(false);
    expect(f.showMessageBox, "the skipped prompt is not replayed when the take ends").not.toHaveBeenCalled();
  });
  it("prompts as before when no take is running, also after one has ended", () => {
    const f = withWindow();
    f.api.setTakeLive(true); f.api.setTakeLive(false);
    f.updaterHandlers["update-downloaded"]({ version: "9.9.9" });
    expect(f.showMessageBox).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ message: "Filow 9.9.9 is ready." }));
    expect(f.notificationShow).toHaveBeenCalledOnce();
  });
  it("takes only the boolean true as a live take, whatever a sender puts on the channel", () => {
    const f = withWindow();
    f.api.setTakeLive("yes");
    f.updaterHandlers["update-downloaded"]({ version: "9.9.9" });
    expect(f.showMessageBox).toHaveBeenCalledOnce();
  });
  it("stays silent while a PowerPoint slideshow runs", () => {
    const f = withWindow();
    f.api.setSlideShowRunning(true);
    f.updaterHandlers["update-downloaded"]({ version: "9.9.9" });
    expect(f.showMessageBox).not.toHaveBeenCalled();
    expect(f.notificationShow).not.toHaveBeenCalled();
  });
  it("ends the take when its page goes away, so the flag cannot silence prompts for good", () => {
    for (const leave of [
      (win: FakeWindow) => win.webContents.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false }), // Settings from the menu
      (win: FakeWindow) => win.webContents.emit("render-process-gone", {}, { reason: "crashed" }),
      (win: FakeWindow) => win.emit("closed"),
    ]) {
      const f = withWindow(), win = fakeWindow();
      const dispose = vi.fn(async () => {});
      f.api.setTrackingSession({ owner: win.webContents, dispose });
      f.api.endTakeWithPage(win);
      f.api.setTakeLive(true);
      // a hash change or a frame inside the page is not the page going away
      win.webContents.emit("did-start-navigation", { isMainFrame: true, isSameDocument: true });
      win.webContents.emit("did-start-navigation", { isMainFrame: false, isSameDocument: false });
      f.updaterHandlers["update-downloaded"]({ version: "9.9.9" });
      expect(f.showMessageBox, "the take is still live").not.toHaveBeenCalled();
      expect(dispose).not.toHaveBeenCalled();
      leave(win);
      expect(dispose).toHaveBeenCalledOnce();
      f.updaterHandlers["update-downloaded"]({ version: "9.9.9" });
      expect(f.showMessageBox, "the take ended with its page").toHaveBeenCalledOnce();
    }
  });
});

type FakeWindow = EventEmitter & { webContents: EventEmitter & { setWindowOpenHandler(fn: (details: { url: string }) => { action: string }): void; open?: (details: { url: string }) => { action: string } } };
function fakeWindow(): FakeWindow {
  const webContents = Object.assign(new EventEmitter(), {
    open: undefined as FakeWindow["webContents"]["open"],
    setWindowOpenHandler(fn: (details: { url: string }) => { action: string }) { webContents.open = fn; },
  });
  return Object.assign(new EventEmitter(), { webContents });
}

// SEC-04: will-navigate allowlist and window.open denied on every window.
describe("windows stay on Filow's own pages", () => {
  const guarded = () => {
    const f = fixture(), win = fakeWindow();
    f.api.guardNavigation(win);
    const navigate = (url: string) => { const event = { preventDefault: vi.fn() }; win.webContents.emit("will-navigate", event, url); return event.preventDefault.mock.calls.length > 0; };
    return { f, win, navigate, app: f.api.APP_URL as string };
  };
  it("lets a page move between Filow's own pages", () => {
    const { f, navigate, app } = guarded();
    expect(navigate(`${app}/settings/local`)).toBe(false);
    expect(navigate(`${app}/mirror?compact=1`)).toBe(false);
    expect(f.openExternal).not.toHaveBeenCalled();
  });
  it("refuses every other destination and hands web links to the system browser", () => {
    const { f, navigate, app } = guarded();
    expect(navigate("https://evil.test/")).toBe(true);
    expect(f.openExternal).toHaveBeenCalledExactlyOnceWith("https://evil.test/");
    for (const url of [`blob:${app}/3f1c`, "file:///C:/Windows/win.ini", "javascript:alert(1)", "data:text/html,x", "ms-msdt:/id", "not a url"]) {
      expect(navigate(url), url).toBe(true);
    }
    expect(f.openExternal, "only web and mail addresses leave the app").toHaveBeenCalledOnce();
    // look-alikes of the app address are other sites
    expect(navigate(app.replace("127.0.0.1", "127.0.0.1.evil.test"))).toBe(true);
    expect(navigate(app.replace(/:\d+$/, ":1"))).toBe(true);
    expect(navigate(app.replace("http:", "https:"))).toBe(true);
  });
  it("never lets a page open a window", () => {
    const { f, win, app } = guarded();
    for (const url of ["about:blank", "file:///C:/Windows/win.ini", `${app}/mirror`, "https://docs.example/"]) {
      expect(win.webContents.open?.({ url }), url).toEqual({ action: "deny" });
    }
    expect(f.openExternal.mock.calls.map(c => c[0])).toEqual([`${app}/mirror`, "https://docs.example/"]);
  });
  it("guards every window main.js creates", () => {
    // points-window.js holds the floating windows (overlay, points window) main.js opens
    const source = readFileSync(new URL("./main.js", import.meta.url), "utf8") + readFileSync(new URL("./points-window.js", import.meta.url), "utf8");
    const windows = source.match(/new (deps\.)?BrowserWindow\(/g)?.length ?? 0;
    const guards = (source.match(/^\s+(deps\.)?guardNavigation\(/gm)?.length ?? 0)
      // the welcome window refuses every navigation and every window by itself
      + (/"will-navigate", event => event\.preventDefault\(\)\);\s+win\.webContents\.setWindowOpenHandler\(\(\) => \(\{ action: "deny" \}\)\);/.test(source) ? 1 : 0);
    expect(windows).toBeGreaterThanOrEqual(5);
    expect(guards, "a new window needs guardNavigation(win)").toBe(windows);
  });
});

// I18N-01 for the shell: every menu, dialog and splash text is a key of the shared dictionary, so the
// core parity test covers it in every language. main.js keeps no table of its own, and every key it
// names exists (sharedText falls back to the bare key, which would show "menu.x" in the menu).
describe("desktop shell texts", () => {
  const source = readFileSync(new URL("./main.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const en = DICTIONARIES.en as Record<string, string>;
  it("keeps no language table of its own", () => {
    expect(source.match(/^\s*(?:it|en|ru|ro|ja):\s*\{/gm) ?? [], "move the text into packages/core/src/i18n").toEqual([]);
  });
  it("names only keys the dictionary has", () => {
    const keys = [
      ...[...source.matchAll(/\bmt\("(\w+)"/g)].map(m => `menu.${m[1]}`),
      ...[...source.matchAll(/\bst\("(\w+)"/g)].map(m => `shell.splash.${m[1]}`),
      ...[...source.matchAll(/sharedText\("([\w.]+)"/g)].map(m => m[1]),
    ];
    expect(keys.length).toBeGreaterThan(40);
    expect([...new Set(keys)].filter(k => !(k in en))).toEqual([]);
  });
  it("asks about local AI in the user's language, with the machine filled in", () => {
    expect(t("shell.localAi.machine", "it", { ram: 16 })).toBe("Questo computer: 16 GB di RAM");
    expect(langFromLocale("it-IT")).toBe("it");
    expect(isLang("xx")).toBe(false);
  });
});

// Review of the five-language pass, finding 10: the key check above only sees literal keys in the
// source. Here the shell runs (menu, first-start questions, update prompts, splash) with a recording
// dictionary, so computed keys (mt(k), tx(key), `catalog.${n}`) are checked as they are asked for.
describe("desktop shell texts at run time", () => {
  const LANGS5 = Object.keys(DICTIONARIES) as (keyof typeof DICTIONARIES)[];
  const missing = (keys: Iterable<string>) => {
    const out: string[] = [];
    for (const key of keys) for (const lang of LANGS5) if (!((DICTIONARIES[lang] as Record<string, string>)[key] ?? "").trim()) out.push(`${lang} ${key}`);
    return out;
  };
  const fakeWin = () => ({ webContents: Object.assign(new EventEmitter(), { send: vi.fn() }), loadURL: vi.fn(), isDestroyed: () => false });
  const machine = (platform: string) => ({ ramGb: 32, gpu: "Fake GPU", freeGb: 200, platform, recommended: { profile: "advanced", models: ["clef", "gemma4:e4b"], ollama: true, downloadGb: 9.5 } });

  it("builds the menu on Windows, macOS and Linux only from keys every language has", () => {
    for (const platform of ["win32", "darwin", "linux"]) {
      const f = fixture({}, { platform });
      for (const lang of LANGS5) { f.api.setLang(lang); f.api.buildMenu(fakeWin()); }
      expect(f.asked.size, platform).toBeGreaterThan(20);
      expect(missing(f.asked), platform).toEqual([]);
    }
  });

  it("asks the first-start and update questions only from keys every language has", async () => {
    const f = fixture();
    f.api.setLocalAiHardware(machine("win32"));
    await f.api.offerLocalAi();
    await f.api.checkForUpdates({ manual: true });
    for (const key of ["title", "local", "guard", "download", "starting"]) f.api.st(key);
    const asked = [...f.asked];
    for (const prefix of ["shell.localAi.", "catalog.", "menu.", "shell.splash."]) expect(asked.some((k) => k.startsWith(prefix)), prefix).toBe(true);
    // st() is called with names this test made up: only the ones the dictionary has count as asked by the shell.
    const real = asked.filter((k) => !k.startsWith("shell.splash.") || k in DICTIONARIES.en);
    expect(missing(real)).toEqual([]);
  });

  it("names every model of the catalogue in every language", () => {
    const f = fixture();
    expect(f.catalog.length).toBeGreaterThan(5);
    expect(missing(f.catalog.map((n) => `catalog.${n}`))).toEqual([]);
  });

  it("names the machine in the user's language: ПК in Russian, Mac on a Mac", async () => {
    const message = async (lang: string, platform: string) => {
      const f = fixture({}, { platform });
      f.api.setLang(lang);
      f.api.setLocalAiHardware(machine(platform));
      await f.api.offerLocalAi();
      return (f.showMessageBox.mock.calls[0] as unknown[]).map((a) => (a as { message?: string } | null)?.message).find(Boolean);
    };
    expect(await message("ru", "win32")).toContain("на этом ПК без облака");
    expect(await message("ru", "darwin")).toContain("на этом Mac без облака");
    expect(await message("en", "win32")).toContain("on this PC without any cloud");
    expect(await message("it", "linux")).not.toContain("{device}");
  });
});
// I18N-02 for the shell: a dialog never carries a sentence written into the code, because that
// sentence stays English for an Italian user. Text comes from mt() or the shared dictionary.
describe("an update check that gets no answer", () => {
  const timedOut = () => new Error("net::ERR_CONNECTION_TIMED_OUT");
  const setup = () => {
    vi.useFakeTimers();
    const f = fixture({}, { updateFeed: true }), send = vi.fn();
    const win = { isDestroyed: () => false, webContents: { isDestroyed: () => false, send } };
    f.api.setLang("it"); f.api.setMainWin(win); f.api.loadUpdater();
    const states = () => send.mock.calls.filter(c => c[0] === "update:status").map(c => c[1]);
    // electron-updater tells its listeners of every failed try before it rejects
    const fail = (make: () => Error) => async () => { f.updaterHandlers["checking-for-update"](undefined as any); const e = make(); f.updaterHandlers.error(e as any); throw e; };
    return { ...f, win, states, fail };
  };
  afterEach(() => { vi.useRealTimers(); });
  it("tries again by itself, and one short break is not shown", async () => {
    const f = setup();
    f.checkForUpdates.mockImplementationOnce(f.fail(timedOut)).mockResolvedValueOnce({ updateInfo: { version: "9.9.9" } });
    const done = f.api.checkForUpdates({ manual: true });
    await vi.advanceTimersByTimeAsync(2_000); await done;
    expect(f.checkForUpdates).toHaveBeenCalledTimes(2);
    expect(f.states().map(s => s.status)).not.toContain("error");
    expect(f.showMessageBox).not.toHaveBeenCalled();
  });
  it.each([[0, 1], [1, 0]])("then explains it in words and offers the download page (button %i)", async (response, opened) => {
    const f = setup();
    f.checkForUpdates.mockImplementation(f.fail(timedOut)); f.showMessageBox.mockResolvedValue({ response });
    const done = f.api.checkForUpdates({ manual: true });
    void f.api.checkForUpdates({ manual: true }); // a second press while it tries
    await vi.advanceTimersByTimeAsync(7_000); await done;
    expect(f.checkForUpdates).toHaveBeenCalledTimes(3);
    expect(f.showMessageBox).toHaveBeenCalledOnce();
    expect(f.showMessageBox).toHaveBeenCalledWith(f.win, expect.objectContaining({
      message: "Filow non riesce a raggiungere il server degli aggiornamenti.",
      detail: expect.stringMatching(/GitHub[\s\S]*VPN[\s\S]*net::ERR_CONNECTION_TIMED_OUT$/), buttons: ["Apri la pagina di download", "Chiudi"], cancelId: 1 }));
    expect(f.states().at(-1)).toMatchObject({ status: "error", network: true });
    expect(f.openExternal.mock.calls).toEqual(opened ? [["https://github.com/stefandsl/filow-releases/releases/latest"]] : []);
  });
  it.each([21_000, 13_500])("starts no new try after half a minute (each fails after %i ms)", async ms => {
    const f = setup(), t0 = Date.now(), at: number[] = [];
    f.checkForUpdates.mockImplementation(() => { at.push(Date.now() - t0); return new Promise((_, no) => { setTimeout(() => no(timedOut()), ms); }); });
    const done = f.api.checkForUpdates({ manual: true });
    await vi.advanceTimersByTimeAsync(60_000); await done;
    expect(at).toEqual([0, ms + 2_000]);
  });
  it("waits 2 s and then 5 s between the tries", async () => {
    const f = setup(), t0 = Date.now(), at: number[] = [];
    f.checkForUpdates.mockImplementation(async () => { at.push(Date.now() - t0); throw timedOut(); });
    const done = f.api.checkForUpdates({ manual: true });
    await vi.advanceTimersByTimeAsync(10_000); await done;
    expect(at).toEqual([0, 2_000, 7_000]);
  });
  describe("a server that goes silent", () => {
    const ask = () => {
      const f = setup(), r = Object.assign(new EventEmitter(), { abort: vi.fn(() => r.emit("abort")) }), fail = vi.fn();
      (f.httpExecutor as any).addTimeOutHandler(r, fail, 60_000);
      const answer = (read = true) => { const res = new EventEmitter(); if (read) res.on("data", () => {}); r.emit("response", res); return res; };
      return { r, answer, failed: () => fail.mock.calls.map(c => c[0].message) };
    };
    const silent = ["net::ERR_TIMED_OUT"];
    it.each(["close", "redirect"])("is given up after 30 s, also after %s", async event => {
      const q = ask(); q.r.emit(event);
      await vi.advanceTimersByTimeAsync(29_000); expect(q.failed()).toEqual([]);
      await vi.advanceTimersByTimeAsync(300_000); expect(q.failed()).toEqual(silent); expect(q.r.abort).toHaveBeenCalledOnce();
    });
    it("is given up in the middle of its answer, and a long download is not", async () => {
      const q = ask(), res = q.answer();
      for (let i = 0; i < 20; i++) { await vi.advanceTimersByTimeAsync(20_000); res.emit("data", "x"); }
      expect(q.failed()).toEqual([]);
      await vi.advanceTimersByTimeAsync(30_000); expect(q.failed()).toEqual(silent);
    });
    it.each(["end", "error", "aborted"])("is no failure after the answer's %s", async event => {
      const q = ask(); q.answer().emit(event, new Error("x")); await vi.advanceTimersByTimeAsync(300_000); expect(q.failed()).toEqual([]);
    });
    it("leaves an answer alone that nobody reads yet", async () => {
      const q = ask(), res = q.answer(false); expect(res.listenerCount("data")).toBe(0);
      await vi.advanceTimersByTimeAsync(300_000); expect(q.failed()).toEqual([]);
    });
    it("is no failure after a redirect that aborts and asks anew", async () => {
      const q = ask(); q.r.emit("redirect"); q.r.abort(); await vi.advanceTimersByTimeAsync(300_000); expect(q.failed()).toEqual([]);
    });
  });
  it("holds the updater's own requests while Offline mode is on", async () => {
    const f = setup(), asks = f.updaterFilter.mock.calls[0][1], cb = vi.fn();
    asks({ url: "https://github.com/x" }, cb); expect(cb).toHaveBeenLastCalledWith({ cancel: false });
    await f.api.applyOffline(null, true);
    asks({ url: "https://github.com/x" }, cb); expect(cb).toHaveBeenLastCalledWith({ cancel: true });
  });
  it.each([
    ["net::ERR_INTERNET_DISCONNECTED", "net::ERR_INTERNET_DISCONNECTED"], ["net::ERR_NAME_NOT_RESOLVED", "net::ERR_NAME_NOT_RESOLVED"], ["net::ERR_HTTP2_PING_FAILED", "net::ERR_HTTP2_PING_FAILED"],
    ["connect ECONNREFUSED 1.2.3.4:443", "ECONNREFUSED"], ["Unable to find latest version on GitHub (https://x): Error: net::ERR_CONNECTION_RESET\n at y", "net::ERR_CONNECTION_RESET"],
    ["net::ERR_CERT_AUTHORITY_INVALID", ""], ["net::ERR_TOO_MANY_REDIRECTS", ""], ["net::ERR_ABORTED", ""], ["HttpError: 404", ""], ["429, \nXML:\n<p>fixed net::ERR_CONNECTION_TIMED_OUT</p>", ""],
  ])("reads the network code of %s", (message, code) => {
    expect(createRequire(import.meta.url)("./updater-policy.js").networkErrorCode(new Error(message))).toBe(code);
  });
  it("does not repeat an answer that is wrong", async () => {
    const f = setup();
    f.checkForUpdates.mockImplementation(f.fail(() => new Error("Cannot find latest.yml: 404")));
    await f.api.checkForUpdates({ manual: true });
    expect(f.checkForUpdates).toHaveBeenCalledOnce();
    expect(f.showMessageBox).toHaveBeenCalledWith(f.win, expect.objectContaining({ message: "Impossibile controllare gli aggiornamenti." }));
    expect(f.states().at(-1)).toMatchObject({ status: "error", network: false });
  });
  it("stops when Offline mode is switched on between two tries", async () => {
    const f = setup();
    f.checkForUpdates.mockImplementation(f.fail(timedOut));
    const done = f.api.checkForUpdates({ manual: true });
    await vi.advanceTimersByTimeAsync(500);
    await f.api.applyOffline(null, true); f.showMessageBox.mockClear();
    await vi.advanceTimersByTimeAsync(30_000); await done;
    expect(f.checkForUpdates).toHaveBeenCalledOnce();
    expect(f.showMessageBox).not.toHaveBeenCalled();
    expect(f.states().at(-1)).toMatchObject({ status: "none", error: "" });
  });
  it("opens no dialog over a talk that started meanwhile", async () => {
    const f = setup();
    f.checkForUpdates.mockImplementation(f.fail(timedOut));
    const done = f.api.checkForUpdates({ manual: true });
    f.api.setTakeLive(true);
    await vi.advanceTimersByTimeAsync(7_000); await done;
    expect(f.showMessageBox).not.toHaveBeenCalled();
    expect(f.states().at(-1)).toMatchObject({ status: "error" });
  });
  it("still reports a download that fails", async () => {
    const f = setup();
    f.checkForUpdates.mockImplementation(async () => { f.updaterHandlers["update-available"]({ version: "9.9.9" }); f.updaterHandlers.error(timedOut() as any); return { updateInfo: { version: "9.9.9" } }; });
    await f.api.checkForUpdates({ manual: true });
    expect(f.states().at(-1)).toMatchObject({ status: "error", network: true });
  });
});

describe("desktop shell dialogs", () => {
  it("answers a manual update check in the user's language", async () => {
    const f = fixture(); f.api.setLang("it");
    await f.api.checkForUpdates({ manual: true }); // the fake build has no update feed
    expect(f.showMessageBox).toHaveBeenCalledWith(null, expect.objectContaining({ message: "Gli aggiornamenti funzionano solo nell'app installata." }));
  });
  it("holds no hard-coded sentence in any dialog call", () => {
    const source = readFileSync(new URL("./main.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    // The startup failure box is left alone: it can fire before the settings (and so the language) are read.
    const allowed = new Set(["Filow failed to start"]);
    const sentences: string[] = [];
    for (const call of source.matchAll(/dialog\s*\.show(?:MessageBox|ErrorBox)\(/g)) {
      let depth = 1, end = call.index + call[0].length;
      while (depth > 0 && end < source.length) { const ch = source[end++]; if (ch === "(") depth++; else if (ch === ")") depth--; }
      const text = source.slice(call.index, end).replace(/\$\{[^}]*\}/g, "");
      for (const literal of text.matchAll(/"([^"\n]*)"|`([^`]*)`/g)) {
        const value = literal[1] ?? literal[2];
        if (/\p{L}{2,} \p{L}{2,}/u.test(value) && !allowed.has(value)) sentences.push(`line ${source.slice(0, call.index).split("\n").length}: ${value.slice(0, 60)}`);
      }
    }
    expect(sentences, "move these texts into MENU_TEXT (en and it) and read them with mt()").toEqual([]);
  });
});

// Review T3 finding 7: reverting the first-run dialog changes failed no test. Finding 8: the welcome's
// speech-setup answer is kept on disk until offerLocalAi() uses it.
describe("first-run dialogs after the welcome", () => {
  it.each([false, true])("loads the first page with registry unavailable (welcome answered: %s)", async answered => {
    const f = fixture();
    f.api.setLocalAiHardware({ ramGb: 16, cores: 8, freeGb: 100, gpuKind: "none", recommended: { models: ["gemma4:e2b"], ollama: true, downloadGb: 4.3 } });
    if (answered) f.api.patchSettings({ welcomeSetupAnswer: { choice: { models: ["gemma4:e2b"], ollama: true } } });
    const fail = vi.fn();
    await f.api.launchFirstRun(fail);
    expect(fail).not.toHaveBeenCalled();
    expect(f.windows.at(-1).loadURL).toHaveBeenCalledOnce();
    expect(f.windows.at(-1).show).toHaveBeenCalledOnce();
    expect(f.showMessageBox).toHaveBeenCalledTimes(answered ? 0 : 1);
  });

  it("keeps the saved failure on reopen and retries from the group download control", async () => {
    const f = fixture();
    const frame = { url: f.api.APP_URL };
    const win = { webContents: { mainFrame: frame, isDestroyed: () => false, send: vi.fn() }, isDestroyed: () => false };
    const event = { sender: win.webContents, senderFrame: frame };
    f.api.setMainWin(win);
    f.api.wireScreenSense();
    await f.ipcHandlers["setup:editKeys"](event);
    expect(f.showItemInFolder).toHaveBeenCalledWith(path.join("G:/fake", ".env"));
    const names = ["nemotron-streaming", "s1-mini"];
    const size = await f.ipcHandlers["setup:quote"](event, names);
    expect(size).toBeGreaterThan(484219808);
    expect(f.outbound).not.toHaveBeenCalled();
    const failure = { name: names[0], percent: 0, loaded: 0, total: size, seconds: null, failed: true, errorKey: "speech.verifyFailed" };
    f.api.patchSettings({ setupQueue: { items: names.map(name => ({ name, bytes: size / 2 })), next: 0, failure } });
    await f.api.resumeSetup();
    expect(f.ipcHandlers["setup:status"](event)).toEqual(failure);
    expect(await f.ipcHandlers["setup:start"](event, names)).toBe(false);
    await f.api.applyOffline(null, true);
    await f.ipcHandlers["setup:retry"](event);
    await vi.waitFor(() => expect(f.ipcHandlers["setup:status"](event)).toMatchObject({
      name: names[0], failed: true, errorKey: "offline.downloadDisabled",
    }));
    expect(await f.ipcHandlers["setup:start"](event, ["s1-mini"])).toBe(true);
    await vi.waitFor(() => expect(f.ipcHandlers["setup:status"](event)).toMatchObject({ name: "s1-mini", failed: true }));
  });

  it.each([
    ["nemotron-streaming", "speech"], ["s1-mini", "cleanup"], ["gemma4:e2b", "pull"],
  ])("stops an active %s and discards subsequent transfers", async (name, id) => {
    const f = fixture();
    const frame = { url: f.api.APP_URL };
    const win = { webContents: { mainFrame: frame, isDestroyed: () => false, send: vi.fn() }, isDestroyed: () => false };
    const event = { sender: win.webContents, senderFrame: frame };
    f.api.setMainWin(win);
    f.api.wireScreenSense();
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const transfer = vi.fn(() => pending);
    const cancel = vi.fn(finish);
    f.api.interceptSetupTransfer({ cancel, speech: transfer, cleanup: transfer });
    if (id === "pull") {
      f.outbound.mockImplementation((_url: string, options: RequestInit) => {
        options.signal!.addEventListener("abort", finish);
        return transfer().then(() => { throw Error("aborted pull"); });
      });
    }
    f.api.patchSettings({ setupQueue: { items: [name, "s1-mini"].map(name => ({ name, bytes: 10 })), checked: true, next: 0 } });
    const running = f.api.resumeSetup();
    await vi.waitFor(() => expect(transfer).toHaveBeenCalledOnce());
    if (id === "pull") await f.ipcHandlers["setup:cancel"](event);
    else await f.ipcHandlers["models:cancel"](event, id);
    await running;
    expect(transfer).toHaveBeenCalledOnce();
    if (id !== "pull") expect(cancel).toHaveBeenCalledWith(id);
    expect(f.api.settings().setupQueue).toBeUndefined();
    expect(f.ipcHandlers["setup:status"](event)).toBeNull();
  });

  it("stops a queue while its live quote is pending, without starting a transfer", async () => {
    const f = fixture();
    const frame = { url: f.api.APP_URL };
    const win = { webContents: { mainFrame: frame, isDestroyed: () => false, send: vi.fn() }, isDestroyed: () => false };
    const event = { sender: win.webContents, senderFrame: frame };
    f.api.setMainWin(win);
    f.api.wireScreenSense();
    f.api.patchSettings({ setupQueue: { items: [{ name: "lfm3-vl", bytes: 10 }], next: 0 } });
    const running = f.api.resumeSetup();
    await f.ipcHandlers["setup:cancel"](event);
    await running;
    expect(f.api.settings().setupQueue).toBeUndefined();
    expect(f.ipcHandlers["setup:status"](event)).toBeNull();
    expect(f.outbound).toHaveBeenCalledTimes(1);
  });

  it("the welcome answered the speech setup: offerLocalAi asks nothing and returns that answer", async () => {
    const f = fixture();
    Object.assign(f.api.welcomeSetup, { shown: true, choice: { models: ["clef-flash"], ollama: true } });
    expect(await f.api.offerLocalAi()).toEqual({ models: ["clef-flash"], ollama: true });
    expect(f.showMessageBox).not.toHaveBeenCalled();
  });
  it("an answer saved by a launch that quit before the server check is used, not asked again, then dropped", async () => {
    const f = fixture();
    f.api.patchSettings({ welcomeSetupAnswer: { choice: { models: ["gemma4:e4b"], ollama: true } } });
    expect(await f.api.offerLocalAi()).toEqual({ models: ["gemma4:e4b"], ollama: true });
    expect(f.showMessageBox).not.toHaveBeenCalled();
    expect(f.api.settings().welcomeSetupAnswer).toBeUndefined();
    const g = fixture();
    g.api.patchSettings({ welcomeSetupAnswer: { choice: null } });
    expect(await g.api.offerLocalAi()).toBeNull();
    expect(g.showMessageBox).not.toHaveBeenCalled();
  });
  it("with no answer anywhere, the native question is still asked", async () => {
    const f = fixture();
    await f.api.offerLocalAi(); // the fake machine (0 GB RAM) still gets the Lite recommendation
    expect(f.showMessageBox).toHaveBeenCalledOnce();
  });

});

// Review T3 findings 2, 3, 8 on the main-process side of the welcome (the IPC handlers call these).
describe("welcome setup step, main process", () => {
  const tick = () => new Promise((r) => setTimeout(r, 20));
  it("no hardware scan answer before the window is shown; welcome:ready shows it and lets the scan run", async () => {
    const f = fixture();
    const show = vi.fn();
    f.api.setWelcomeWin({ show });
    let offer: unknown = null;
    void f.api.welcomeOfferForStep().then((o: unknown) => { offer = o; });
    await tick();
    expect(offer).toBeNull();
    f.api.onWelcomeReady();
    expect(show).toHaveBeenCalledOnce();
    for (let i = 0; i < 50 && !offer; i++) await tick();
    expect(offer).toMatchObject({ ask: true, device: "pc" });
  });
  it("offers the installed catalog offline from the registry and sends nothing on decline", async () => {
    const f = fixture();
    f.api.setLocalAiHardware({ ramGb: 8, cores: 2, freeGb: 100, gpuKind: "none",
      recommended: { models: ["nemotron-streaming", "lfm3-vl", "gemma4:e2b"], ollama: true, downloadGb: 6.3 } });
    f.api.setWelcomeWin({ show() {} });
    f.api.onWelcomeReady();
    const offer = await f.api.welcomeOfferForStep();
    expect(offer.ask).toBe(true);
    expect(offer.bytes).toBeGreaterThan(6e9);
    f.api.chooseWelcomeSetup(false);
    expect(f.outbound).not.toHaveBeenCalled();
    expect(f.api.settings().setupQueue).toBeUndefined();
  });

  it("the answer is written to settings.json at once (survives a quit before the server check)", async () => {
    const f = fixture();
    f.api.setWelcomeWin({ show() {} });
    f.api.onWelcomeReady();
    await f.api.welcomeOfferForStep();
    f.api.chooseWelcomeSetup(false);
    expect(f.api.settings().welcomeSetupAnswer).toEqual({ choice: null });
    const written = f.writeFileSync.mock.calls.map((c: unknown[]) => String(c[1])).join("\n");
    expect(written).toContain("welcomeSetupAnswer");
  });
  it("accepting when no offer was shown (the scan failed, the card said 'set up from Settings') downloads nothing", () => {
    const f = fixture();
    f.api.chooseWelcomeSetup(true);
    expect(f.api.welcomeSetup.choice).toBeNull();
    expect(f.api.welcomeSetup.shown).toBe(true);
  });
  it.each([true, false])("saves the Lite route with its accepted queue (accept=%s)", async accept => {
    const f = fixture();
    f.api.setLocalAiHardware({ ramGb: 8, cores: 2, freeGb: 100, gpuKind: "none",
      recommended: { profile: "lite", models: ["lfm3-vl"], ollama: true, downloadGb: 1.5 } });
    f.api.setWelcomeWin({ show() {} });
    f.api.onWelcomeReady();
    const offer = await f.api.welcomeOfferForStep();
    expect(offer.freellmReady).toBe(false);
    f.api.chooseWelcomeSetup(accept, true, "local");
    if (accept) {
      expect(f.api.settings().okFilow).toMatchObject({ provider: "local", seeScreen: "on" });
      expect(f.api.settings().setupQueue.items).toContainEqual(expect.objectContaining({ name: "lfm3-vl" }));
    } else {
      expect(f.api.settings().okFilow?.seeScreen).toBeUndefined();
      expect(f.api.settings().setupQueue).toBeUndefined();
    }
  });
  it("accepting the offer the step showed returns what to install", async () => {
    const f = fixture();
    f.api.setWelcomeWin({ show() {} });
    f.api.onWelcomeReady();
    await f.api.welcomeOfferForStep();
    f.api.chooseWelcomeSetup(true);
    expect(f.api.welcomeSetup.choice?.models?.length).toBeGreaterThan(0);
  });
  it.each([
    ["win32", "Ctrl + Alt", "Ctrl + Win"],
    ["darwin", "Control + Option", "Control + Command"],
    ["linux", "Ctrl + Alt", "Ctrl + Super"],
  ] as const)("welcome:context reports real %s talk and dictation shortcut labels from settings", async (platform, talk, dictation) => {
    const f = fixture({}, { platform });
    f.api.initializeUiPreferences();
    const welcomeUrl = pathToFileURL(path.join("G:/fake", "welcome.html")).href;
    const welcomeWin = { isDestroyed: () => false, webContents: { isDestroyed: () => false, mainFrame: { url: welcomeUrl }, getURL: () => welcomeUrl } };
    f.api.setWelcomeWin(welcomeWin);
    const ctx = await f.ipcHandlers["welcome:context"]({ sender: welcomeWin.webContents, senderFrame: welcomeWin.webContents.mainFrame });
    expect(ctx.shortcuts).toEqual({ talk, dictation });
    f.api.patchSettings({ okFilow: { hotkey: "ctrl+shift" }, dictation: { chord: "alt+shift" } });
    const custom = await f.ipcHandlers["welcome:context"]({ sender: welcomeWin.webContents, senderFrame: welcomeWin.webContents.mainFrame });
    const expectedTalk = platform === "darwin" ? "Control + Shift" : "Ctrl + Shift";
    const expectedDict = platform === "darwin" ? "Option + Shift" : "Alt + Shift";
    expect(custom.shortcuts).toEqual({ talk: expectedTalk, dictation: expectedDict });
  });
  it("remembers the step of a first run that is cut off, only from the welcome and only until it is completed", async () => {
    const f = fixture({});
    f.api.initializeUiPreferences();
    const welcomeUrl = pathToFileURL(path.join("G:/fake", "welcome.html")).href;
    const welcomeWin = { isDestroyed: () => false, webContents: { isDestroyed: () => false, mainFrame: { url: welcomeUrl }, getURL: () => welcomeUrl } };
    f.api.setWelcomeWin(welcomeWin);
    const event = { sender: welcomeWin.webContents, senderFrame: welcomeWin.webContents.mainFrame };
    const reached = async () => (await f.ipcHandlers["welcome:context"](event)).reached;
    expect(await reached()).toBeUndefined();
    f.ipcListeners["welcome:reached"](event, "setup", false);
    const onDisk = () => JSON.parse(String(f.writeFileSync.mock.calls.filter(([file]) => String(file).includes("settings.json")).at(-1)![1])).welcomeReached;
    expect(onDisk()).toEqual({ step: "setup", practice: false });
    expect(await reached()).toEqual({ step: "setup", practice: false });
    f.ipcListeners["welcome:reached"](event, { step: "mic" }, true);
    f.ipcListeners["welcome:reached"]({ sender: {}, senderFrame: { url: "http://127.0.0.1:1/" } }, "intro", true);
    expect(await reached()).toEqual({ step: "setup", practice: false });
    f.api.patchSettings({ welcomeCompleted: true });
    expect(await reached()).toBeUndefined();
    f.ipcListeners["welcome:reached"](event, "intro", true); // a late message after the end
    expect(onDisk()).toEqual({ step: "setup", practice: false });
  });
});

// A window is filled with its backgroundColor until its page is painted (and while it reloads). When
// that colour is not the page's own --bg, the page arrives with a change of shade: the splash and
// the overlay were #08090b / #f7f7f5 under pages that are #121212 / #f6f7f9.
describe("window background colours", () => {
  it("are the page background of the theme tokens, in every window and both themes", () => {
    const source = readFileSync(new URL("./main.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    const tokens = readFileSync(new URL("../web/app/theme-tokens.css", import.meta.url), "utf8");
    const bg = (css: string) => /--bg:\s*(#[0-9a-f]{6})/i.exec(css)?.[1].toLowerCase();
    const want = { dark: bg(tokens), light: bg(tokens.slice(tokens.indexOf(':root[data-theme="light"]'))) };
    expect(want.dark && want.light && want.dark !== want.light, "theme-tokens.css gives --bg for both themes").toBe(true);
    // The region picker is black on purpose: it shows a frozen picture of the screen, not a page.
    // Floating windows (points-window.js) take theirs as `background` (a value or a function) from main.js.
    const all = [...source.matchAll(/\bbackground(?:Color)?:\s*(?:\(\)\s*=>\s*)?([^,\n]+)/g)].map((m) => m[1].trim()).filter((value) => value !== '"#000000"');
    const themed = all.map((value) => /^uiTheme\(\) === "dark" \? "(#[0-9a-f]{6})" : "(#[0-9a-f]{6})"$/i.exec(value));
    expect(all.filter((_, i) => !themed[i]), "every window background in main.js picks its colour with uiTheme()").toEqual([]);
    expect(themed.length).toBeGreaterThanOrEqual(5); // settings, splash, overlay, points window, main window
    const floating = readFileSync(new URL("./points-window.js", import.meta.url), "utf8");
    expect(floating.match(/#[0-9a-f]{6}\b/gi) ?? [], "points-window.js takes its colours from main.js").toEqual([]);
    for (const m of themed) expect({ dark: m![1].toLowerCase(), light: m![2].toLowerCase() }).toEqual(want);
  });
});

// A second launch on the same profile used to start its own servers, crash on EADDRINUSE and leave the
// running window where it was (packaged build, 2026-11-10). Now it starts nothing and the running Filow
// comes forward. The lock is keyed on userData, so FILOW_USER_DATA_DIR profiles keep running side by side.
describe("single instance per profile", () => {
  const fakeWindow = (state: { visible?: boolean; minimized?: boolean } = {}) => {
    const w = { visible: state.visible ?? true, minimized: state.minimized ?? false, focused: false,
      isDestroyed: () => false, isVisible: () => w.visible, isMinimized: () => w.minimized, isFocused: () => w.focused,
      restore: vi.fn(() => { w.minimized = false; }), show: vi.fn(() => { w.visible = true; }), focus: vi.fn(() => { w.focused = true; }) };
    return w;
  };
  it("a second launch on a profile already in use starts nothing and leaves", () => {
    const f = fixture({}, { lockHeld: true });
    expect(f.appExit).toHaveBeenCalledWith(0);
    expect(f.whenReady, "main() must not start: no servers, no splash, no ports").not.toHaveBeenCalled();
  });
  it("the first launch starts as before", () => {
    const f = fixture();
    expect(f.appExit).not.toHaveBeenCalled();
    expect(f.whenReady).toHaveBeenCalledOnce();
  });
  it("the lock is claimed after the test profile is applied, so other profiles run side by side", () => {
    const f = fixture({ FILOW_USER_DATA_DIR: "G:/FILOW/tmp/probe-profile" });
    expect(f.calls.indexOf("setPath userData G:/FILOW/tmp/probe-profile")).toBeGreaterThanOrEqual(0);
    expect(f.calls.indexOf("lock")).toBeGreaterThan(f.calls.indexOf("setPath userData G:/FILOW/tmp/probe-profile"));
  });
  it("brings the running main window forward, restoring it when minimized", () => {
    const f = fixture(); const win = fakeWindow({ minimized: true });
    f.api.setMainWin(win);
    f.appHandlers["second-instance"]({}, ["Filow.exe"], "G:/");
    expect(win.restore).toHaveBeenCalledOnce();
    expect(win.show).toHaveBeenCalledOnce();
    expect(win.focused).toBe(true);
  });
  it("brings the welcome forward while it is open", () => {
    const f = fixture(); const main = fakeWindow({ visible: false }), welcome = fakeWindow();
    f.api.setMainWin(main); f.api.setWelcomeWin(welcome);
    f.appHandlers["second-instance"]({}, ["Filow.exe"], "G:/");
    expect(welcome.focused).toBe(true);
    expect(main.show, "the main window is not shown over the welcome").not.toHaveBeenCalled();
  });
  it("reopens a previously shown main window on the second-instance event", () => {
    const f = fixture();
    const main = fakeWindow({ visible: false });
    f.api.setMainWin(main, true);
    f.appHandlers["second-instance"]({}, ["Filow.exe"], "G:/");
    expect(main.visible).toBe(true);
    expect(main.focused).toBe(true);
    expect(main.restore).not.toHaveBeenCalled();
  });
});

describe("test isolation: FILOW_QA_NO_GLOBAL_INPUT=1 (global-input.js)", () => {
  it("registers no global shortcut, refuses the microphone, never writes the clipboard and gives Chromium its fake device", () => {
    const f = fixture({ FILOW_QA_NO_GLOBAL_INPUT: "1" }, { qaBuild: true });
    expect(f.processExit).not.toHaveBeenCalled();
    f.api.patchSettings({ screenSense: true, screenHotkey: "Control+Alt+S" });
    // it does not try at all: no "taken by another app" in the start log of a test instance
    expect(f.api.registerHotkey()).toEqual({ ok: true, inputOff: true });
    expect(f.registerShortcut).not.toHaveBeenCalled();
    expect(f.api.permissionFor("media")).toBe(false);
    expect(f.api.permissionFor("display-capture")).toBe(true);
    f.api.copyText("from the test instance");
    expect(f.writeText).not.toHaveBeenCalled();
    expect(f.calls).toContain("switch use-fake-device-for-media-stream");
  });
  it("control: without the switch the same calls reach Electron", () => {
    const f = fixture();
    f.api.patchSettings({ screenSense: true, screenHotkey: "Control+Alt+S" });
    expect(f.api.registerHotkey()).toEqual({ ok: true });
    expect(f.registerShortcut).toHaveBeenCalledOnce();
    expect(f.api.permissionFor("media")).toBe(true);
    f.api.copyText("from the user");
    expect(f.writeText).toHaveBeenCalledWith("from the user");
    expect(f.calls.filter((c: string) => c.startsWith("switch "))).toEqual([]);
    expect(f.processExit).not.toHaveBeenCalled();
  });
  // STANDARDS SEC-13: a released build has no test mode. Started with the switch it cannot run isolated,
  // so it leaves before it touches a profile, the instance lock, a Chromium switch or a window.
  it("a released build started with the switch leaves at once, before the profile, the lock and any window", () => {
    const f = fixture({ FILOW_QA_NO_GLOBAL_INPUT: "1", FILOW_USER_DATA_DIR: "G:/fake/profile" });
    expect(f.processExit).toHaveBeenCalledWith(1);
    expect(f.calls[0]).toBe("process.exit 1");
    // what the stand-in exit lets run afterwards is a normal Filow, never a half isolated one
    expect(f.calls).not.toContain("switch use-fake-device-for-media-stream");
  });
  it("the fake microphone and the socket log stay off in a released build, and work in a QA build", () => {
    const f = fixture({ FILOW_OKF_FAKE_MIC: "G:/fake/take.wav" });
    expect(f.calls.filter((c: string) => c.startsWith("switch "))).toEqual([]);
    const qa = fixture({ FILOW_OKF_FAKE_MIC: "G:/fake/take.wav" }, { qaBuild: true });
    expect(qa.calls).toContain("switch use-file-for-fake-audio-capture G:/fake/take.wav");
  });
});

// Full screen hides the frame and the menu on Windows: the page's bar at the top asks main to leave it,
// minimise or close (window-controls.js). main.js wires it with its own sender rule (uiSender).
describe("the full-screen bar's buttons, as main.js wires them", () => {
  function setup() {
    const f = fixture();
    const page = (url: string) => { const wc: any = { isDestroyed: () => false, send: vi.fn() }; wc.mainFrame = { url }; return wc; };
    const win = { webContents: page(`${f.api.APP_URL}/`), isDestroyed: () => false, isFullScreen: () => true, setFullScreen: vi.fn(), minimize: vi.fn(), close: vi.fn() };
    f.api.setMainWin(win);
    const from = (wc: any) => ({ sender: wc, senderFrame: wc.mainFrame });
    return { f, win, page, from };
  }
  it("the main window's own page leaves full screen, minimises and closes it", async () => {
    const { f, win, from } = setup();
    f.ipcListeners["window:exitFullScreen"](from(win.webContents));
    f.ipcListeners["window:minimize"](from(win.webContents));
    f.ipcListeners["window:close"](from(win.webContents));
    expect(win.setFullScreen).toHaveBeenCalledWith(false);
    expect(win.minimize).toHaveBeenCalledOnce();
    expect(win.close).toHaveBeenCalledOnce();
    expect(await f.ipcHandlers["window:isFullScreen"](from(win.webContents))).toBe(true);
  });
  it("the main window on another origin, or another page, is refused", async () => {
    const { f, win, page, from } = setup();
    const elsewhere = { ...from(win.webContents), senderFrame: { url: "https://example.invalid/" } };
    f.ipcListeners["window:close"](elsewhere);
    f.ipcListeners["window:minimize"](from(page(`${f.api.APP_URL}/mirror`)));
    expect(win.close).not.toHaveBeenCalled();
    expect(win.minimize).not.toHaveBeenCalled();
    expect(() => f.ipcHandlers["window:isFullScreen"](elsewhere)).toThrow("Denied");
  });
});

describe("pilot update isolation", () => {
  it("never loads or calls the updater for manual, automatic or install requests", async () => {
    const f = fixture({}, { updateFeed: true, updates: false });
    await f.api.checkForUpdates();
    await f.api.checkForUpdates({ manual: true });
    expect(f.api.loadUpdater()).toBe(false);
    f.api.setUpdateState({ status: "downloaded", version: "future" });
    f.api.installUpdate();
    expect(f.updaterLoad).not.toHaveBeenCalled();
    expect(f.checkForUpdates).not.toHaveBeenCalled();
    expect(f.quitAndInstall).not.toHaveBeenCalled();
    expect(f.showMessageBox).not.toHaveBeenCalled();
    expect(f.appendFileSync.mock.calls.filter(c => String(c[1]).includes("Updates are off"))).toHaveLength(1);
  });
  it.each([undefined, true])("keeps updates working with metadata %s", async updates => {
    const f = fixture({}, { updateFeed: true, updates });
    await f.api.checkForUpdates({ manual: true });
    expect(f.checkForUpdates).toHaveBeenCalledOnce();
    expect(f.api.loadUpdater().autoInstallOnAppQuit).toBe(false);
    f.updaterHandlers["update-downloaded"]({ version: "1.2.2", sha512: "sha-122" });
    f.checkForUpdates.mockResolvedValueOnce({ isUpdateAvailable: true, updateInfo: { version: "1.2.2", sha512: "sha-122" } });
    await f.api.installUpdate();
    expect(f.quitAndInstall).toHaveBeenCalledOnce();
  });
});

describe("N-09 recalled downloaded update guard", () => {
  const downloaded = { version: "1.2.2", sha512: "sha-bad", downloadedFile: path.join("fake-cache", "pending", "Filow-1.2.2-win-x64.exe") };
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("rechecks before quit and skips install, discards cache, and quits when the feed recalled BAD to GOOD", async () => {
    const f = fixture({}, { updateFeed: true });
    const u = f.api.loadUpdater();
    expect(u.autoInstallOnAppQuit).toBe(false);
    f.updaterHandlers["update-downloaded"](downloaded);
    f.checkForUpdates.mockResolvedValueOnce({ isUpdateAvailable: false, updateInfo: { version: "1.2.1", sha512: "sha-good" } });
    const event = { preventDefault: vi.fn() };
    f.appHandlers["before-quit"](event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    await flush();
    expect(f.checkForUpdates).toHaveBeenCalledOnce();
    expect(f.quitAndInstall).not.toHaveBeenCalled();
    expect(f.clearDownloadedCache).toHaveBeenCalledOnce();
    expect(f.appQuit).toHaveBeenCalledOnce();
    const secondQuit = { preventDefault: vi.fn() };
    f.appHandlers["before-quit"](secondQuit);
    expect(secondQuit.preventDefault).not.toHaveBeenCalled();
  });

  it("rechecks on Restart and discards the recalled update and tells the user instead of installing", async () => {
    const f = fixture({}, { updateFeed: true });
    const win = { webContents: { send: vi.fn(), isDestroyed: () => false }, isDestroyed: () => false };
    f.api.setMainWin(win);
    f.api.loadUpdater();
    f.updaterHandlers["update-downloaded"](downloaded);
    f.showMessageBox.mockClear();
    f.checkForUpdates.mockResolvedValueOnce({ isUpdateAvailable: false, updateInfo: { version: "1.2.1", sha512: "sha-good" } });
    await f.api.installUpdate();
    expect(f.checkForUpdates).toHaveBeenCalledOnce();
    expect(f.quitAndInstall).not.toHaveBeenCalled();
    expect(f.clearDownloadedCache).toHaveBeenCalledOnce();
    expect(f.showMessageBox).toHaveBeenCalledWith(win, expect.objectContaining({ message: expect.stringContaining("1.2.2") }));
    expect(win.webContents.send).toHaveBeenLastCalledWith("update:status", expect.objectContaining({ status: "none", version: "" }));
  });

  it("installs silently on quit when the feed still offers the same version and sha512", async () => {
    const f = fixture({}, { updateFeed: true });
    f.api.loadUpdater();
    f.updaterHandlers["update-downloaded"](downloaded);
    f.checkForUpdates.mockResolvedValueOnce({
      isUpdateAvailable: true,
      updateInfo: { version: "1.2.2", sha512: "sha-bad", files: [{ url: "Filow-1.2.2-win-x64.exe", sha512: "sha-bad" }] },
    });
    const event = { preventDefault: vi.fn() };
    f.appHandlers["before-quit"](event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    await flush();
    expect(f.quitAndInstall).toHaveBeenCalledWith(true, false);
    const installQuit = { preventDefault: vi.fn() };
    f.appHandlers["before-quit"](installQuit);
    expect(installQuit.preventDefault).not.toHaveBeenCalled();
  });

  it("refuses to install when the feed offers the same version with a different sha512", async () => {
    const f = fixture({}, { updateFeed: true });
    f.api.loadUpdater();
    f.updaterHandlers["update-downloaded"](downloaded);
    f.checkForUpdates.mockResolvedValueOnce({
      isUpdateAvailable: true,
      updateInfo: { version: "1.2.2", sha512: "sha-tampered", files: [{ url: "Filow-1.2.2-win-x64.exe", sha512: "sha-tampered" }] },
    });
    await f.api.installUpdate();
    expect(f.quitAndInstall).not.toHaveBeenCalled();
    expect(f.clearDownloadedCache).toHaveBeenCalledOnce();
  });

  it("refuses to install on feed error, offline mode, or timeout", async () => {
    const errFx = fixture({}, { updateFeed: true });
    errFx.api.loadUpdater();
    errFx.updaterHandlers["update-downloaded"](downloaded);
    errFx.checkForUpdates.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const quitErr = { preventDefault: vi.fn() };
    errFx.appHandlers["before-quit"](quitErr);
    expect(quitErr.preventDefault).toHaveBeenCalledOnce();
    await flush();
    expect(errFx.quitAndInstall).not.toHaveBeenCalled();
    expect(errFx.appQuit).toHaveBeenCalledOnce();

    const offFx = fixture({ FILOW_OFFLINE: "1" }, { updateFeed: true });
    offFx.api.startupOffline();
    offFx.api.loadUpdater();
    offFx.updaterHandlers["update-downloaded"](downloaded);
    await offFx.api.installUpdate();
    expect(offFx.checkForUpdates).not.toHaveBeenCalled();
    expect(offFx.quitAndInstall).not.toHaveBeenCalled();

    vi.useFakeTimers();
    try {
      const slowFx = fixture({}, { updateFeed: true });
      slowFx.api.loadUpdater();
      slowFx.updaterHandlers["update-downloaded"](downloaded);
      slowFx.checkForUpdates.mockImplementationOnce(() => new Promise(() => {}));
      const quitSlow = { preventDefault: vi.fn() };
      slowFx.appHandlers["before-quit"](quitSlow);
      expect(quitSlow.preventDefault).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(10_500);
      expect(slowFx.quitAndInstall).not.toHaveBeenCalled();
      expect(slowFx.appQuit).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});


it.each(["en", "it", "ru", "ro", "ja"] as const)("shows a disabled pilot update menu in %s", lang => {
  const f = fixture({}, { updateFeed: true, updates: false });
  f.api.setLang(lang);
  f.api.buildMenu({ webContents: new EventEmitter(), isDestroyed: () => false });
  const items = f.menu.mock.calls[0][0].flatMap((item: any) => item.submenu ?? []);
  expect(items).toContainEqual({ label: t("menu.updatesOff", lang), enabled: false });
});

describe("Windows installation boundaries", () => {
  it.each([true, false])("preserves Office registration with profile override %s", async isolated => {
    const dir = mkdtempSync(path.join(tmpdir(), "office-fixture-"));
    const key = path.join(dir, "registration");
    writeDisk(key, "installed manifest");
    const spawn = vi.fn(() => {
      writeDisk(key, "changed");
      const p = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter() });
      queueMicrotask(() => p.emit("exit", 0));
      return p;
    });
    try {
      const f = fixture(isolated ? { FILOW_USER_DATA_DIR: "/private" } : {}, { qaBuild: !isolated, childProcess: { spawn } });
      await f.api.registerPptManifest();
      expect(readFileSync(key, "utf8")).toBe("installed manifest");
      expect(spawn).not.toHaveBeenCalled();
    } finally { rmSync(dir, { recursive: true }); }
  });

  it("skips roaming lookup on isolated migration", () => {
    expect(fixture({ FILOW_USER_DATA_DIR: "/private" }).api.migrateLegacyProfile()).toBe(false);
  });

  const rule = { ApplicationName: "d:/PRIVATE/Filow.exe", Enabled: true, Direction: 1, Action: 1, Profiles: 2, Protocol: 6, LocalPorts: "58110-58111" };
  it("keeps private QA listeners on loopback until LAN is requested", () => {
    expect(fixture({}, { qaBuild: true }).api.serverHost()).toBe("127.0.0.1");
    expect(fixture({ FILOW_PRIVATE_LAN: "1" }, { qaBuild: true }).api.serverHost()).toBe("0.0.0.0");
  });
  it("gives a matching TCP block precedence over an allow on either service", () => {
    for (const LocalPorts of ["58110", "58111", "*"]) {
      const rules = [rule, { ...rule, Action: 0, LocalPorts }];
      const execFileSync = () => JSON.stringify({ profiles: 2, rules });
      const f = fixture({ FILOW_PORT: "58110", FILOW_SESSION_PORT: "58111" }, { childProcess: { execFileSync } });
      expect(f.api.firewallStatus()).toBe("blocked");
    }
  });
  it.each([
    [rule, "ok"], [{ ...rule, ApplicationName: "D:/old/Filow.exe" }, "missing"],
    [{ ...rule, Enabled: false }, "missing"], [{ ...rule, Profiles: 4 }, "missing"],
    [{ ...rule, Protocol: 17 }, "missing"], [{ ...rule, LocalPorts: "58110" }, "missing"],
    [{ ...rule, Direction: 2 }, "missing"], [{ ...rule, Action: 0 }, "blocked"],
  ])("checks the inbound TCP rule %j", (row, status) => {
    const execFileSync = vi.fn(() => JSON.stringify({ profiles: 2, rules: [row] }));
    const f = fixture({ FILOW_PORT: "58110", FILOW_SESSION_PORT: "58111" }, { childProcess: { execFileSync } });
    expect(f.api.firewallStatus()).toBe(status);
  });
});
