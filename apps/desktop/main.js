// Desktop shell: runs the Next.js standalone server and the session relay inside
// Electron and opens the app in a window. Keys live in <userData>/.env, talking
// points in <userData>/script.md. Topology: ARCHITECTURE.md §5.3.
//   LAN mode (default): both servers bind 0.0.0.0 so a phone on the Wi-Fi can open
//     the mirror; the spend endpoints are gated by a per-launch random password.
//   Hosted mode: FILOW_SESSION_URL (+ ACCESS_PASSWORD) in .env points the
//     engine at a public session server; local servers stay on 127.0.0.1.
const { app, BrowserWindow, Menu, shell, session, dialog: electronDialog, desktopCapturer, globalShortcut: electronShortcuts, ipcMain, screen, nativeTheme, systemPreferences, Notification, clipboard: electronClipboard } = require("electron");

// `--self-test=<new folder>` (self-test.js): checks the parts of this copy instead of starting Filow. First of
// all, because it gives the run a profile and ports of its own before anything below reads them.
const SELF_TEST = require("./self-test").prepare(process.argv, process.env);
if (SELF_TEST?.error) {
  console.error(SELF_TEST.error);
  process.exit(2);
}

// Links leave the app only as web or mail addresses: never file:, custom protocols or scripts.
function openExternalSafe(url) {
  let u;
  try { u = new URL(String(url)); } catch { return Promise.resolve(); }
  if (!["https:", "http:", "mailto:"].includes(u.protocol)) { console.warn(`blocked external link ${u.protocol}`); return Promise.resolve(); }
  return shell.openExternal(u.toString());
}
// The system's own privacy settings pages (microphone permission): only these two schemes, never a link.
function openSystemSettings(url) {
  let u;
  try { u = new URL(String(url)); } catch { return Promise.resolve(); }
  if (!["ms-settings:", "x-apple.systempreferences:"].includes(u.protocol)) { console.warn(`blocked settings link ${u.protocol}`); return Promise.resolve(); }
  return shell.openExternal(u.toString());
}
// SEC-04: a window stays on Filow's own pages. Any other navigation is refused and a page cannot open
// a window; web and mail links go to the system browser instead (openExternalSafe drops the rest).
// The pages loaded from files (splash, region picker) have nowhere to go at all.
function isAppPage(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === "http:" && u.origin === APP_URL; // not blob: or data: made by a page
  } catch {
    return false;
  }
}
function guardNavigation(win) {
  win.webContents.on("will-navigate", (event, url) => {
    if (isAppPage(url)) return;
    event.preventDefault();
    void openExternalSafe(url);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    void openExternalSafe(url);
    return { action: "deny" };
  });
}
// Test isolation (global-input.js): with FILOW_QA_NO_GLOBAL_INPUT=1 this run registers no global shortcut, never
// writes the clipboard and never opens a real microphone (Chromium uses its fake device instead).
// A test switch like the others (qa.js): development and QA packages only. A released build started with it
// leaves before it opens a profile, a window, a hook or a port, rather than run without the isolation.
const { globalInputOff, refusedInRelease, shortcutsFor, clipboardFor, permissionAllowed, OFF_LINE, REFUSED_LINE } = require("./global-input");
if (refusedInRelease(process.env, require("./qa.js").isQaBuild(app))) {
  console.error(REFUSED_LINE);
  process.exit(1);
}
const INPUT_OFF = globalInputOff(process.env, require("./qa.js").isQaBuild(app));
const globalShortcut = shortcutsFor(electronShortcuts, INPUT_OFF);
const clipboard = clipboardFor(electronClipboard, INPUT_OFF);
// Measured runs (qa-headless.js): with FILOW_QA_HEADLESS=1 nothing of this run appears on screen. Every
// window, tray icon, message box and notification goes through these helpers (qa-headless-wiring.test.ts).
const qaHeadless = require("./qa-headless");
if (qaHeadless.refusedInRelease(process.env, require("./qa.js").isQaBuild(app))) {
  console.error(qaHeadless.REFUSED_LINE);
  process.exit(1);
}
const HEADLESS = qaHeadless.headless(process.env, require("./qa.js").isQaBuild(app));
qaHeadless.setHeadless(HEADLESS, (line) => logLine(line));
const { showWindow, dialogFor } = qaHeadless;
const dialog = dialogFor(electronDialog);
// The other test switches of the speed baseline (OK Filow's synthetic screen, the pretended laptop) never
// reach a released build's code: gone from the environment before anything reads it.
if (!require("./qa.js").isQaBuild(app)) for (const k of ["FILOW_OKF_QA_SCREEN", "FILOW_QA_HARDWARE", "FILOW_QA_SOCKET_LOG", "FILOW_QA_PROBE_SERVER_OUTBOUND"]) delete process.env[k];
/** Shows a window at start; with test isolation on, without taking the keyboard from the window the person is using. */
const showAtStart = (w, name = "main window") => showWindow(w, name, INPUT_OFF);
if (INPUT_OFF) app.commandLine.appendSwitch("use-fake-device-for-media-stream");
/** The shell's rule by permission name only; which page may ask is decided in page-permissions.js. Its own job: no microphone with test isolation on, unless a test recording stands in. */
const permissionFor = (permission) => permissionAllowed(permission, { off: INPUT_OFF, fakeMic: Boolean(process.env.FILOW_OKF_FAKE_MIC) && require("./qa.js").isQaBuild(app) });
// Test builds only: FILOW_OKF_FAKE_MIC=<wav> feeds that file to every microphone, so OK Filow's voice
// paths can be checked end to end without a person talking.
// QA builds only (apps/desktop/qa.js): never unlocked by a file next to the exe.
if (process.env.FILOW_OKF_FAKE_MIC && require("./qa.js").isQaBuild(app)) {
  app.commandLine.appendSwitch("use-fake-device-for-media-stream");
  app.commandLine.appendSwitch("use-file-for-fake-audio-capture", process.env.FILOW_OKF_FAKE_MIC);
}
// The QA take audit collects socket opens from the relay here and from the web child there.
if (process.env.FILOW_QA_SOCKET_LOG && require("./qa.js").isQaBuild(app)) {
  const socketLog = process.env.FILOW_QA_SOCKET_LOG;
  require("./qa.js").installSocketLog((line) => require("node:fs").appendFileSync(socketLog, line));
}
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const http = require("node:http");
const crypto = require("node:crypto");

const privateAppId = require("./package.json").privateAppId;
if (privateAppId && !process.env.FILOW_USER_DATA_DIR) {
  process.env.FILOW_USER_DATA_DIR = path.join(app.getPath("appData"), privateAppId);
  Object.assign(process.env, { FILOW_PORT: "58110", FILOW_SESSION_PORT: "58111", FILOW_HTTPS_PORT: "58112", FILOW_OFFLINE: "1", OLLAMA_URL: "http://127.0.0.1:0" });
}
const privateLaunch = Boolean(process.env.FILOW_USER_DATA_DIR || require("./qa.js").isQaBuild(app));
const PORT = Number(process.env.FILOW_PORT || 4747);
const SESSION_PORT = Number(process.env.FILOW_SESSION_PORT || 4748);
const APP_URL = `http://127.0.0.1:${PORT}`;

const packaged = app.isPackaged;
// Packaged: resources/app/apps/web/server.js and resources/server/bundle.js.
// Dev: ../web/.next/standalone/apps/web/server.js and ../server/dist/bundle.js.
const resources = packaged ? process.resourcesPath : path.join(__dirname, "..");
const webServer = packaged
  ? path.join(resources, "app", "apps", "web", "server.js")
  : path.join(resources, "web", ".next", "standalone", "apps", "web", "server.js");
const sessionServer = packaged ? path.join(resources, "server", "bundle.js") : path.join(resources, "server", "dist", "bundle.js");
const seedDir = packaged ? resources : path.join(resources, "web");
// Isolated QA profile; must be set before any profile or Chromium cache access.
if (process.env.FILOW_USER_DATA_DIR) {
  if (!path.isAbsolute(process.env.FILOW_USER_DATA_DIR)) throw new Error("FILOW_USER_DATA_DIR must be absolute");
  fs.mkdirSync(process.env.FILOW_USER_DATA_DIR, { recursive: true });
  app.setPath("userData", process.env.FILOW_USER_DATA_DIR);
  app.setPath("sessionData", process.env.FILOW_USER_DATA_DIR);
}
// Pin the launch override before reading the seeded profile .env. Port zero disables model access.
if (process.env.FILOW_USER_DATA_DIR || INPUT_OFF || (app.isPackaged && require("./qa.js").isQaBuild(app))) {
  require("./qa.js").blockTestModelPort();
  process.env.OLLAMA_URL = require("./localai").isolatedOllamaUrl(process.env.OLLAMA_URL) || "http://127.0.0.1:0";
}
const userData = app.getPath("userData");
// One Filow per profile (single-instance.js): a second launch starts nothing and brings the running
// window forward instead of fighting for the ports. Keyed on userData, so test profiles still coexist.
const { claimSingleInstance, windowToFront, bringToFront } = require("./single-instance");
const firstInstance = claimSingleInstance(app, () => {
  if (HEADLESS) return;
  logLine("second launch on this profile: bringing the running window forward");
  bringToFront(windowToFront({ welcome: welcomeWin, main: mainWin, mainWasShown, splash }));
});
if (!firstInstance) {
  logLine("second launch on this profile: Filow already runs, leaving");
  app.exit(0);
}
// Native crash dumps (main, renderer, GPU, utility) stay on this PC under userData/Crashpad; nothing
// is uploaded. "Report a problem" lists them but never includes them; nothing is sent by Filow.
app.setPath("crashDumps", path.join(userData, "Crashpad"));
require("electron").crashReporter.start({ uploadToServer: false });
if (firstInstance) {
  const expireDiagnostics = () => {
    try { require("./diag").sweepDiagnostics(userData); } catch { /* retry on the next sweep */ }
  };
  expireDiagnostics();
  const timer = setInterval(expireDiagnostics, 60_000);
  timer.unref();
  app.on("will-quit", () => clearInterval(timer));
}
const envFile = path.join(userData, ".env");
const scriptFile = path.join(userData, "script.md");
const settingsFile = path.join(userData, "settings.json");
// ---- Rebrand compatibility (Intelliprompter -> Filow, 0.8.0) ----
// Installed copies keep working: the profile folder moves once, legacy FILOW_* / INTELLIPROMPTER_*
// environment names are both accepted, the NSIS appId is unchanged so upgrades replace the old
// install, and the PowerPoint registration is rewritten to the new manifest path.
const LEGACY_ENV_PREFIX = "INTELLIPROMPTER_";

function aliasLegacyEnv() {
  for (const [k, v] of Object.entries(process.env)) {
    if (k.startsWith(LEGACY_ENV_PREFIX) && v !== undefined) {
      const nk = "FILOW_" + k.slice(LEGACY_ENV_PREFIX.length);
      if (!(nk in process.env)) process.env[nk] = v;
    }
  }
}

/** Copies settings, keys, script, certificates, add-in files and the tunnel tool from the old profile, once. */
function migrateLegacyProfile() {
  if (privateLaunch) return false;
  if (fs.existsSync(settingsFile) || fs.existsSync(envFile)) return false;
  const appData = app.getPath("appData");
  const legacyDirs = [path.join(appData, "@intelliprompter", "desktop"), path.join(appData, "Intelliprompter")];
  const src = legacyDirs.find((d) => fs.existsSync(path.join(d, "settings.json")) || fs.existsSync(path.join(d, ".env")));
  if (!src) return false;
  fs.mkdirSync(userData, { recursive: true });
  for (const entry of ["settings.json", ".env", "script.md", "install-choices.json", "certs", "powerpoint", "bin"]) {
    const from = path.join(src, entry);
    if (!fs.existsSync(from)) continue;
    try {
      fs.cpSync(from, path.join(userData, entry), { recursive: true });
    } catch (err) {
      logLine(`migration: could not copy ${entry}: ${err.message}`);
    }
  }
  logLine(`migrated profile from ${src}`);
  return true;
}

/** After a profile move the Office registration points at the old manifest path; rewrite it. */
async function refreshPptRegistrationAfterMigration() {
  if (privateLaunch) return;
  if (!settings.pptInstalled) return;
  try {
    writeLocalPptManifest();
    await registerPptManifest();
    if (process.platform === "win32") {
      await runPowerShell(`Remove-ItemProperty -Path 'Registry::HKCU\\Software\\Microsoft\\Office\\16.0\\WEF\\Developer' -Name 'Intelliprompter' -ErrorAction SilentlyContinue`);
    } else if (process.platform === "darwin") {
      fs.rmSync(path.join(macWefDir, "intelliprompter.manifest.xml"), { force: true });
    }
    logLine("PowerPoint registration refreshed after migration");
  } catch (err) {
    logLine(`PowerPoint registration refresh failed: ${err.message}`);
  }
}


// ---- Screen Sense (ARCHITECTURE.md §6.1): sources, region picker, global hotkey ----
const DEFAULT_HOTKEY = "CommandOrControl+Shift+Space";
let settings = { screenHotkey: DEFAULT_HOTKEY, screenSense: true, contentProtection: false, remoteShare: false, mirrorHost: "", lang: "", theme: "system", overlayAuto: true, overlayHidden: false, overlayOpacity: 0.94 };

// Shell strings live in the shared dictionary (packages/core/src/i18n, bundled to vendor/i18n.js), so
// the parity check covers them in every language. The page owns the language choice and tells us over
// IPC; "" = system locale.
const { t: sharedText, isLang, langFromLocale } = require("./vendor/i18n");
function menuLang() {
  return isLang(settings.lang) ? settings.lang : langFromLocale(app.getLocale());
}
/** A menu or dialog text of the shell: `menu.<key>` in the shared dictionary. */
function mt(key, vars) {
  return sharedText(`menu.${key}`, menuLang(), vars);
}
let initialUiSettings = {};
function loadSettings() {
  try {
    const loaded = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
    if (loaded && typeof loaded === "object" && !Array.isArray(loaded)) {
      initialUiSettings = { ...loaded };
      settings = { ...settings, ...loaded };
    }
  } catch {
    /* first run */
  }
  // Offline stays on until the user switches it off. Set here, before anything can ask the network;
  // FILOW_OFFLINE=1 in the environment or the profile .env wins over a saved "off".
  if (settings.offline === true) changeWebEnv({ FILOW_OFFLINE: "1" });
  offline = process.env.FILOW_OFFLINE === "1";
  // Older shells wrote true/true automatically. Each launch starts on the LAN.
  // Record an off choice in the old format so reopening with an older shell also stays local.
  if (settings.remoteShare !== false || settings.remoteShareChosen !== true) {
    settings.remoteShare = false;
    settings.remoteShareChosen = true;
    saveSettings();
  }
}
function saveSettings(candidate = settings) {
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  const temporary = settingsFile + ".tmp";
  try {
    // flush: on the disk before the rename, or a power cut can leave an empty settings file
    fs.writeFileSync(temporary, JSON.stringify(candidate, null, 2), { flush: true });
    fs.renameSync(temporary, settingsFile);
    settings = candidate;
  } catch (error) {
    try { fs.rmSync(temporary, { force: true }); } catch { /* original error wins */ }
    throw error;
  }
}

let mainWin = null;
let prompterActions;
let mainWasShown = false;

const { createUiPreferences, trustedUiSender, createWelcomeController } = require("./ui-preferences");
const { pathToFileURL } = require("node:url");
const welcomeFile = path.join(__dirname, "welcome.html");
const welcomeUrl = pathToFileURL(welcomeFile).href;
let uiPreferences, welcomeController, welcomeWin = null;
const firstWindowShown = Promise.withResolvers();
let startupTransition = false, quitting = false;
let welcomeHydrationTimer;
const { probeSetup, ollamaDiskModels, withCleanup, setupOffer, setupChoice, savedSetupAnswer, createOfferGate, CLEANUP_MODEL } = require("./welcome-setup");
/** shown: the welcome's speech-setup step was answered; choice: that answer (install choices or null); rec, installed: what the offer was made from; offered: the offer the step showed. */
const setupDownloads = require("./setup-downloads");
const welcomeSetup = { shown: false, choice: null, rec: null, installed: null, offered: null };
// The hardware scan behind the offer waits until the welcome window is on screen (opened in welcome:ready).
const welcomeOffer = createOfferGate(computeWelcomeOffer);
const welcomeSetupOffer = () => welcomeOffer.get();
async function computeWelcomeOffer() {
  const scanStarted = Date.now();
  const info = await localAiInfo(); // await: the scan may become asynchronous (localai.js)
  logLine(`welcome: hardware scan ${Date.now() - scanStarted} ms`);
  const installed = await probeSetup({
    fetchJson: () => localAi.fetchOllamaTags(),
    sherpaReady: () => sttStatus().model === "ready",
    // Chromium's CacheStorage for this profile: empty or absent = no Whisper model can be cached yet.
    browserCache: () => {
      const dir = path.join(userData, "Service Worker", "CacheStorage");
      return fs.existsSync(dir) && fs.readdirSync(dir).length > 0;
    },
    diskModels: () => ollamaDiskModels(process.env.OLLAMA_MODELS || path.join(os.homedir(), ".ollama", "models"), (d) => fs.readdirSync(d), path.join),
    cleanupReady: () => s1Runtime().status().model,
  });
  const { net } = require("electron");
  const rec = withCleanup(info.recommended, s1Runtime().status(), localAi.CATALOG);
  welcomeSetup.rec = rec;
  welcomeSetup.installed = installed;
  const offer = setupOffer({ hw: info, rec, catalog: localAi.CATALOG, installed, online: !offline && net.isOnline() });
  offer.freellmReady = false;
  if (offer.screenChoice && offer.online && process.env.FREELLMAPI_API_KEY) {
    const check = await require("./vendor/freellm").checkFreeLlm();
    offer.freellmReady = check.ok && check.ready > 0;
  }
  const choice = setupChoice(offer, rec, true, localAi.CATALOG, installed);
  if (choice) {
    const items = await setupItems(choice.models, installed.ollamaRunning);
    welcomeSetup.items = items;
    offer.needsOllama = items.some(i => i.name === "ollama-installer");
    offer.bytes = setupDownloads.totalBytes(items);
    offer.downloadGb = Math.round(offer.bytes / 1e8) / 10;
  }
  return offer;
}

function uiSender(event, welcomeOnly = false) {
  return trustedUiSender(event, {
    welcome: welcomeWin?.webContents,
    pages: [mainWin?.webContents, overlayWin?.webContents, pointsWindow.webContents()].filter(Boolean),
    welcomeUrl, appUrl: APP_URL,
  }, welcomeOnly);
}
// Every renderer-facing channel checks its sender: only the main window and the overlay on the app's
// own origin (uiSender). A page that navigated elsewhere, a subframe or another window gets "Denied".
function appHandle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!uiSender(event)) throw new Error("Denied");
    return fn(event, ...args);
  });
}
function appOn(channel, fn) {
  ipcMain.on(channel, (event, ...args) => { if (uiSender(event)) fn(event, ...args); });
}
// The full-screen bar's buttons act on the main window, asked by the main window's own page only.
const { wireWindowControls, forwardFullScreen } = require("./window-controls");
wireWindowControls({ ipcMain, mainWindow: () => mainWin, trusted: (event) => uiSender(event) });
// Main-process events that must never be reachable from a renderer.
const internalEvents = new (require("node:events"))();
function initializeUiPreferences() {
  uiPreferences = createUiPreferences({
    app, nativeTheme, systemPreferences, platform: process.platform, execPath: process.execPath,
    privateBuild: Boolean(privateAppId),
    portable: !!(process.env.PORTABLE_EXECUTABLE_FILE || process.env.PORTABLE_EXECUTABLE_DIR),
    read: () => settings, save: saveSettings, initial: initialUiSettings,
    canComplete: () => !quitting && !!welcomeWin && !welcomeWin.isDestroyed(),
  });
  welcomeController = createWelcomeController({
    createWindow: createWelcomeWindow,
    complete: () => uiPreferences.complete(),
    isQuitting: () => quitting,
    onFocus: () => uiPreferences.refresh(),
    onFailure: () => {
      clearTimeout(welcomeHydrationTimer);
      dialog.showErrorBox("Filow", sharedText("welcome.loadError", menuLang()));
      app.quit();
    },
    onSaveFailure: result => {
      if (welcomeWin && !welcomeWin.isDestroyed()) void dialog.showMessageBox(welcomeWin, { type: "error", title: "Filow", message: sharedText(result.code, menuLang()) });
    },
    onClosed: () => {
      clearTimeout(welcomeHydrationTimer); welcomeWin = null;
      if (mainWin && !mainWin.isDestroyed() && !quitting) mainWin.focus();
    },
  });
  uiPreferences.subscribe(state => {
    for (const wc of [mainWin, overlayWin, welcomeWin].map((w) => (w && !w.isDestroyed() ? w.webContents : null)).concat(pointsWindow.webContents())) {
      if (!wc) continue;
      if (uiSender({ sender: wc, senderFrame: wc.mainFrame })) wc.send("ui:preferencesChanged", state);
    }
    if (mainWin && !mainWin.isDestroyed()) buildMenu(mainWin);
  });
  // OK Filow's section in Filow Settings: the main window reads and writes the same settings the panel does.
  ipcMain.handle("okfilow:settings:status", event => { if (!uiSender(event)) throw new Error("Denied"); return okFilow ? okFilow.status() : null; });
  ipcMain.handle("okfilow:settings:configure", (event, patch) => { if (!uiSender(event)) throw new Error("Denied"); return okFilow && patch && typeof patch === "object" ? okFilow.applyConfig(patch) : null; });
  ipcMain.handle("okfilow:settings:wake", (event, action, data) => { if (!uiSender(event)) throw new Error("Denied"); return okFilow?.wakeAction(action, data); });
  ipcMain.on("okfilow:settings:openPanel", event => { if (uiSender(event)) okFilow?.togglePanel(); });
  // The "Whiteboard" button in the main window's sidebar: the same window the OK Filow panel opens, with no topic yet.
  ipcMain.handle("okfilow:settings:showWhiteboard", event => { if (!uiSender(event)) throw new Error("Denied"); if (!okFilow) return false; okFilow.showWhiteboard(""); return true; });
  // The "OK Filow" button in the main window's sidebar: the panel the type-to-ask key opens, next to the button, its
  // question box focused. "off" (switched off: the page opens the switch in Settings) or "unavailable" (not running).
  ipcMain.handle("okfilow:settings:openAsk", (event, at) => {
    if (!uiSender(event)) throw new Error("Denied");
    if (!okFilow) return "unavailable";
    const window = BrowserWindow.fromWebContents(event.sender);
    return okFilow.openAsk(window ? require("./okfilow").pagePointOnScreen(window.getContentBounds(), event.sender.getZoomFactor(), at) : null);
  });
  // A question typed on a paired phone the presenter allowed to ask: the main window holds the session (useSession.ts)
  // and passes on what the session server relayed ({ text, device, id, peer }); it waits in OK Filow's inbox
  // (okfilow-phone.js), shown only as a count until the presenter opens it in the panel, which asks them before
  // anything else. "asked", "off", "busy", "bad", "blocked" or "unavailable".
  ipcMain.handle("okfilow:settings:askFromPhone", (event, payload) => {
    if (!uiSender(event)) throw new Error("Denied");
    if (!okFilow) return "unavailable";
    return okFilow.askFromPhone(payload);
  });
  // The devices that may ask OK Filow now (the main window's devices list): questions from any other leave
  // the inbox, and one on screen is withdrawn (revoked, or its right to ask switched off).
  ipcMain.on("okfilow:settings:phoneAskers", (event, ids) => {
    if (!uiSender(event)) return;
    okFilow?.phoneAskers(ids);
  });
  // FreeLLMAPI's section in Filow Settings (freellm.js). The key travels one way only: page to main.
  ipcMain.handle("freellm:status", event => { if (!uiSender(event)) throw new Error("Denied"); return freeLlm().status(); });
  ipcMain.handle("freellm:configure", (event, patch) => { if (!uiSender(event)) throw new Error("Denied"); return freeLlm().configure(patch); });
  // Assistants on this PC (assistants.js). The key goes to the page once, when it is made.
  ipcMain.handle("assistants:status", event => { if (!uiSender(event)) throw new Error("Denied"); return assistants().status(); });
  ipcMain.handle("assistants:configure", (event, patch) => { if (!uiSender(event)) throw new Error("Denied"); return assistants().configure(patch); });
  // Pages have no clipboard permission (page-permissions.js), so the Copy buttons ask here.
  ipcMain.handle("assistants:copy", (event, text) => {
    if (!uiSender(event) || typeof text !== "string" || text.length > 1000) throw new Error("Denied");
    clipboard.writeText(text);
  });
  // Dictation's section in Filow Settings (dictation.js). Status needs OK Filow's talk keys for the conflict check.
  ipcMain.handle("dictation:settings:status", event => { if (!uiSender(event)) throw new Error("Denied"); return dictationStatus(); });
// The user asked for S1-mini by Superwhisper in Settings: one download from huggingface.co, hash checked.
ipcMain.handle("dictation:cleanup:download", event => {
  if (!uiSender(event)) throw new Error("Denied");
  return wantCleanupModel("asked in Settings");
});
// The punctuation and capitals model (Italian, Russian, Romanian, Japanese): the same kind of download.
ipcMain.handle("dictation:punctuation:download", event => {
  if (!uiSender(event)) throw new Error("Denied");
  return wantPunctuationModel("asked in Settings");
});
  ipcMain.handle("dictation:settings:configure", (event, patch) => {
    if (!uiSender(event)) throw new Error("Denied");
    if (patch && typeof patch === "object") getDictation().configure(patch);
    return dictationStatus();
  });
  ipcMain.handle("ui:getPreferences", event => { if (!uiSender(event)) throw new Error("Denied"); return uiPreferences.get(); });
  ipcMain.handle("ui:updatePreferences", (event, patch) => { if (!uiSender(event)) throw new Error("Denied"); return uiPreferences.update(patch); });
  ipcMain.handle("ui:migratePreferences", (event, patch) => { if (!uiSender(event) || event.sender === welcomeWin?.webContents) throw new Error("Denied"); return uiPreferences.migrateLegacy(patch); });
  for (const key of ["lang", "theme"]) ipcMain.on(`ui:${key}`, (event, value) => {
    if (uiSender(event)) void uiPreferences.update({ [key]: value });
  });
  ipcMain.handle("welcome:complete", (event, practice) => {
    if (!uiSender(event, true)) throw new Error("Denied");
    if (!settings.welcomeCompleted) { settings.practicePending = practice === true; saveSettings(); }
    return welcomeController.finish();
  });
  // First-run guide (docs/welcome/ONBOARDING-V2.md). A first run that reaches the welcome answers the
  // speech-setup question there (or skips it), so offerLocalAi() shows no dialog later.
  ipcMain.handle("welcome:context", event => {
    if (!uiSender(event, true)) throw new Error("Denied");
    const firstRun = settings.welcomeCompleted !== true;
    const dictationCore = require("./dictation-core");
    const talkRaw = okFilow ? okFilow.status().hotkey : settings.okFilow && settings.okFilow.hotkey;
    const talkChord = ["ctrl+alt", "ctrl+shift", "alt+shift", "ctrl+meta"].includes(talkRaw) ? talkRaw : "ctrl+alt";
    const dictationChord = dictationCore.sanitizeConfig(settings.dictation, settings.okFilow && settings.okFilow.dictation).chord;
    return {
      firstRun,
      askSetup: firstRun && !settings.localAiOffered,
      reached: firstRun ? settings.welcomeReached : undefined, // { step, practice }
      shortcuts: {
        talk: dictationCore.chordLabel(talkChord, process.platform),
        dictation: dictationCore.chordLabel(dictationChord, process.platform),
      },
    };
  });
  ipcMain.on("welcome:reached", (event, step, practice) => {
    if (!uiSender(event, true) || settings.welcomeCompleted || !/^[a-z]{1,20}$/.test(step)) return;
    settings.welcomeReached = { step, practice: practice === true };
    try { saveSettings(); } catch (err) { logLine(`welcome: step not saved: ${err.message}`); }
  });
  ipcMain.handle("welcome:setupOffer", event => { if (!uiSender(event, true)) throw new Error("Denied"); return welcomeOfferForStep(); });
  ipcMain.handle("welcome:chooseSetup", (event, accept, cleanup, route) => {
    if (!uiSender(event, true) || typeof accept !== "boolean" || typeof cleanup !== "boolean") throw new Error("Denied");
    return chooseWelcomeSetup(accept, cleanup, route);
  });
  ipcMain.on("welcome:openMicSettings", event => {
    if (!uiSender(event, true)) return;
    const url = process.platform === "win32" ? "ms-settings:privacy-microphone" : process.platform === "darwin" ? "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone" : "";
    if (url) void openSystemSettings(url);
  });
  ipcMain.on("welcome:ready", event => {
    if (!uiSender(event, true) || quitting) return;
    onWelcomeReady();
  });
}
/** The welcome is hydrated: show it, and only then let the hardware scan behind the setup step start. */
function onWelcomeReady() {
  clearTimeout(welcomeHydrationTimer);
  showWindow(welcomeWin, "welcome");
  logLine("welcome: window shown");
  welcomeOffer.open();
}
/** The offer the setup step shows. Remembered: only an offer the user has seen can be accepted. */
async function welcomeOfferForStep() {
  const offer = await welcomeSetupOffer();
  welcomeSetup.offered = offer;
  return offer;
}
/**
 * The setup step's answer. No offer shown (the scan failed and the step said "set up from Settings") =
 * nothing to download, whatever the button said; no second scan here.
 */
function chooseWelcomeSetup(accept, cleanup = true, route) {
  const offer = welcomeSetup.offered;
  welcomeSetup.choice = offer ? setupChoice(offer, welcomeSetup.rec, accept, localAi.CATALOG, welcomeSetup.installed, cleanup) : null;
  welcomeSetup.shown = true; // answered: closing the window before this step still gets the question later
  // Kept on disk until offerLocalAi() uses it: quitting before the server check must not ask again.
  settings.welcomeSetupAnswer = { choice: welcomeSetup.choice };
  if (welcomeSetup.choice && welcomeSetup.items) {
    settings.setupQueue = { items: welcomeSetup.items.filter(i => i.name === "ollama-installer" || welcomeSetup.choice.models.includes(i.name)), next: 0 };
  }
  const localReady = welcomeSetup.installed?.ollamaModels.includes("lfm3-vl") || welcomeSetup.choice?.models.includes("lfm3-vl");
  if (offer?.screenChoice && ((route === "local" && localReady) || (route === "freellm" && offer.freellmReady))) {
    settings.okFilow = { ...settings.okFilow, provider: route, seeScreen: "on" };
  }
  try { saveSettings(); } catch (err) { logLine(`welcome: speech setup answer not saved: ${err.message}`); }
  logLine(`welcome: speech setup ${accept ? "accepted" : "declined"}${welcomeSetup.choice ? ` (${welcomeSetup.choice.models.join(", ")})` : ", nothing to download"}`);
  return { ok: true };
}
function showWelcome() { return welcomeController.show(); }
function createWelcomeWindow() {
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const win = new BrowserWindow({
    width: Math.min(1000, area.width), height: Math.min(720, area.height),
    minWidth: Math.min(760, area.width), minHeight: Math.min(540, area.height),
    x: area.x + Math.max(0, Math.floor((area.width - 1000) / 2)),
    y: area.y + Math.max(0, Math.floor((area.height - 720) / 2)),
    title: "Filow", icon: appIcon(), show: false, resizable: true,
    ...(mainWin && !mainWin.isDestroyed() ? { parent: mainWin, modal: false } : {}),
    backgroundColor: uiTheme() === "dark" ? "#121212" : "#f6f7f9",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true,
      preload: path.join(__dirname, "welcome-preload.js") },
  });
  welcomeWin = win;
  win.setMenu(null);
  const fail = () => welcomeController.fail();
  win.webContents.on("will-navigate", event => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("render-process-gone", fail);
  win.webContents.on("did-fail-load", fail);
  welcomeHydrationTimer = setTimeout(fail, 15000);
  logLine("welcome: loading");
  void win.loadFile(welcomeFile).catch(fail);
  return win;
}
let selectedSourceId = null;
let pickerWin = null;
let picking = false;

/** Screens and windows the user may watch, minus this app's own window. Thumbnails are small previews for the chooser. */
async function listSources() {
  const sources = await desktopCapturer.getSources({ types: ["screen", "window"], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: false });
  const self = mainWin ? mainWin.getMediaSourceId() : "";
  return sources
    .filter((s) => s.id !== self && !/^Filow\b/.test(s.name))
    .map((s) => ({ id: s.id, name: s.name, kind: s.id.startsWith("screen") ? "screen" : "window", thumbnail: s.thumbnail.isEmpty() ? "" : s.thumbnail.toDataURL() }));
}

/** The display at native resolution as a NativeImage (memory only). */
async function grabDisplay(display) {
  const sf = display.scaleFactor || 1;
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: { width: Math.round(display.size.width * sf), height: Math.round(display.size.height * sf) },
  });
  const src = sources.find((s) => String(s.display_id) === String(display.id)) || (sources.length === 1 ? sources[0] : null);
  if (!src || src.thumbnail.isEmpty()) throw new Error("could not capture the display");
  return src.thumbnail;
}

/**
 * Region picker: the display is frozen first (grabbed before the overlay opens, like classic
 * screenshot tools), then shown dimmed with a crosshair, a magnifier and the selection size.
 * Resolves to { display, rect, image } in display-relative CSS px, or null.
 */
async function pickRegion() {
  if (pickerWin || picking) return null;
  picking = true;
  let display, image;
  try {
    display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    image = await grabDisplay(display);
  } finally {
    picking = false;
  }
  const frameUrl = "data:image/jpeg;base64," + image.toJPEG(92).toString("base64");
  return new Promise((resolve) => {
    const { x, y, width, height } = display.bounds;
    pickerWin = new BrowserWindow({
      x, y, width, height,
      frame: false, alwaysOnTop: true, skipTaskbar: true, resizable: false, movable: false,
      hasShadow: false, enableLargerThanScreen: true, fullscreenable: false, show: false, backgroundColor: "#000000",
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, "picker-preload.js") },
    });
    guardNavigation(pickerWin);
    ipcMain.handle("picker:frame", (e) => { if (e.sender !== pickerWin?.webContents) throw new Error("Denied"); return { dataUrl: frameUrl }; });
    const finish = (rect) => {
      ipcMain.removeAllListeners("picker:done");
      ipcMain.removeAllListeners("picker:cancel");
      ipcMain.removeHandler("picker:frame");
      const w = pickerWin;
      pickerWin = null;
      if (w && !w.isDestroyed()) w.close();
      resolve(rect ? { display, rect, image } : null);
    };
    ipcMain.on("picker:done", (e, rect) => { if (e.sender === pickerWin?.webContents) finish(rect); });
    ipcMain.on("picker:cancel", (e) => { if (e.sender === pickerWin?.webContents) finish(null); });
    pickerWin.on("closed", () => {
      if (pickerWin) finish(null);
    });
    pickerWin.setAlwaysOnTop(true, "screen-saver");
    pickerWin.loadFile(path.join(__dirname, "picker.html"), { query: { lang: menuLang(), hint: sharedText("shell.picker.hint", menuLang()) } }).then(() => {
      if (!pickerWin) return;
      if (showWindow(pickerWin, "region picker")) pickerWin.focus();
    });
  });
}

/** Crops the chosen rect out of the frozen display (or a fresh grab). JPEG data URL, memory only. */
async function captureRegion(display, rect, image) {
  const img = image || (await grabDisplay(display));
  const { width: iw, height: ih } = img.getSize();
  const kx = iw / display.size.width;
  const ky = ih / display.size.height;
  const crop = {
    x: Math.max(0, Math.round(rect.x * kx)),
    y: Math.max(0, Math.round(rect.y * ky)),
    width: Math.max(1, Math.min(iw, Math.round(rect.width * kx))),
    height: Math.max(1, Math.min(ih, Math.round(rect.height * ky))),
  };
  return "data:image/jpeg;base64," + img.crop(crop).toJPEG(85).toString("base64");
}

// Only Screen Sense's own key: OK Filow's eye/pause keys and its Escape share the process-wide globalShortcut.
let screenHotkeyBound = null;
function onScreenHotkey() {
  if (settings.screenSense) void prompterActions?.send("screen:hotkey");
}
function registerHotkey() {
  if (screenHotkeyBound) { try { globalShortcut.unregister(screenHotkeyBound); } catch { /* was not registered */ } screenHotkeyBound = null; }
  if (!settings.screenSense || !settings.screenHotkey) return { ok: true };
  // Test isolation (global-input.js): a run with global input off does not even try. The stand-in would
  // refuse it, and the start log would then blame another app for a key that was never asked for.
  if (INPUT_OFF) return { ok: true, inputOff: true };
  try {
    const ok = globalShortcut.register(settings.screenHotkey, onScreenHotkey);
    if (ok) screenHotkeyBound = settings.screenHotkey;
    return ok ? { ok: true } : { ok: false, error: `hotkey ${settings.screenHotkey} is taken by another app` };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

function wireScreenSense() {
  const off = () => new Error("Screen Sense is disabled in Settings");
  appHandle("screen:sources", () => (settings.screenSense ? listSources() : Promise.reject(off())));
  appHandle("screen:select", (_e, id) => {
    selectedSourceId = settings.screenSense && typeof id === "string" ? id : null;
  });
  appHandle("screen:pickRegion", async () => {
    if (!settings.screenSense) throw off();
    const picked = await pickRegion();
    if (!picked) return null;
    return { image: await captureRegion(picked.display, picked.rect, picked.image), width: picked.rect.width, height: picked.rect.height };
  });
  // The menu and pairing panel use the same native disclosure and lifetime.
  appOn("remote:set", (_e, on) => {
    if (mainWin && !mainWin.isDestroyed()) void setRemoteShare(mainWin, Boolean(on));
  });
  appHandle("update:status", () => ({ ...updateState, current: app.getVersion() }));
  appOn("update:check", () => void checkForUpdates({ manual: true }));
  appOn("update:install", () => installUpdate());
  appOn("take:live", (_e, on) => setTakeLive(on));
  appHandle("remote:status", linkForPairing);
  wireStt();
  wireModels();
  appHandle("setup:status", event => event.sender === mainWin?.webContents ? setupProgress : null);
  appHandle("setup:cancel", event => {
    if (event.sender === mainWin?.webContents) cancelSetup();
  });
  appHandle("setup:retry", event => {
    if (event.sender === mainWin?.webContents && settings.setupQueue && !preparingSetup) void resumeSetup(true);
  });
  appHandle("setup:quote", async (event, names) => {
    if (event.sender !== mainWin?.webContents || !validSetupNames(names)) throw Error("Denied");
    return setupDownloads.totalBytes(await setupItems(names));
  });
  appHandle("setup:editKeys", event => {
    if (event.sender !== mainWin?.webContents) throw Error("Denied");
    shell.showItemInFolder(envFile);
  });
  appHandle("setup:start", async (event, names) => {
    if (event.sender !== mainWin?.webContents || !validSetupNames(names)) throw Error("Denied");
    if (setupController || preparingSetup) return false;
    const previous = settings.setupQueue;
    if (previous) {
      const selected = previous.names || previous.items.map(item => item.name).filter(name => name !== "ollama-installer");
      if (!previous.failure || (selected.length === names.length && names.every(name => selected.includes(name)))) return false;
    }
    preparingSetup = true;
    try {
      const items = await setupItems(names);
      if (settings.setupQueue !== previous) return false;
      settings.setupQueue = { items, next: 0 };
      saveSettings();
      void resumeSetup();
      return true;
    } finally { preparingSetup = false; }
  });
  appHandle("localai:status", () => localAiState);
  appHandle("net:status", () => {
    const ranked = rankedInterfaces();
    const chosen = ranked.find((i) => i.address === (process.env.FILOW_LAN_IP || lanIp())) || ranked[0] || null;
    return { ip: process.env.FILOW_LAN_IP || lanIp(), iface: chosen ? chosen.name : "", virtual: Boolean(chosen && chosen.score < 0), firewall: firewallStatus(), canAllowFirewall: !privateLaunch, interfaces: ranked.map((i) => ({ name: i.name, address: i.address, virtual: i.score < 0 })) };
  });
  appHandle("net:allowFirewall", () => allowFirewall());
  appHandle("net:useInterface", (_e, address) => {
    if (mainWin && !mainWin.isDestroyed()) applyMirrorHost(mainWin, typeof address === "string" ? address : "");
    return true;
  });
  appHandle("localai:hardware", () => localAiInfo());
  appOn("localai:install", () => void startOllamaInstall());
  // the script editor's local translation found Ollama stopped: start what is installed, download nothing
  appOn("localai:start", () => startOllamaIfWanted("the editor needs Ollama to translate", { needed: true }));
  let checkpoint;
  const takeStore = () => checkpoint ??= require("./take-checkpoint").createTakeCheckpoint(userData);
  app.on("will-quit", () => takeStore().finish());
  // Only the main prompter can reconnect its engine after a renderer crash. This lives
  // for this process only, separate from the public session info and the place on disk.
  let relayIdentity = null;
  appHandle("session:remember", (event, url, identity) => {
    if (event.sender !== mainWin?.webContents || typeof url !== "string" ||
        typeof identity?.id !== "string" || typeof identity?.engineToken !== "string") throw new Error("Denied");
    relayIdentity = { url, id: identity.id, engineToken: identity.engineToken };
  });
  appHandle("session:resume", (event, url) => {
    if (event.sender !== mainWin?.webContents) throw new Error("Denied");
    return relayIdentity && relayIdentity.url === url ? { id: relayIdentity.id, engineToken: relayIdentity.engineToken } : null;
  });
  appHandle("take:openPlace", (event, key, recover) => {
    if (event.sender !== mainWin?.webContents) throw new Error("Denied");
    return takeStore().begin(key, recover);
  });
  appHandle("take:savePlace", (event, writer, version, place) => {
    if (event.sender !== mainWin?.webContents) throw new Error("Denied");
    return checkpoint?.save(writer, version, place) ?? false;
  });
  appOn("session:report", (_e, info) => {
    if (info && typeof info.code === "string" && typeof info.id === "string") {
      const changedSession = !currentSession || currentSession.id !== info.id;
      currentSession = { id: info.id, code: info.code };
      internalEvents.emit("session:code", info.code);
      // a new session (page reloaded): each open floating window joins it, each with its own code
      if (changedSession && overlayWin && !overlayWin.isDestroyed()) void showOverlay();
      if (changedSession) void pointsWindow.reload();
    }
  });
  appHandle("screen:settings", () => ({ hotkey: settings.screenHotkey, enabled: settings.screenSense }));
  appHandle("screen:setSettings", (_e, next) => {
    if (typeof next.hotkey === "string") settings.screenHotkey = next.hotkey.trim();
    if (typeof next.enabled === "boolean") settings.screenSense = next.enabled;
    saveSettings();
    if (!settings.screenSense) selectedSourceId = null;
    const result = { ...registerHotkey(), hotkey: settings.screenHotkey, enabled: settings.screenSense };
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send("screen:settings", { hotkey: settings.screenHotkey, enabled: settings.screenSense });
    return result;
  });
  // getDisplayMedia() in the page resolves to the source chosen in the app's own picker (no Chromium chooser).
  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    if (!settings.screenSense || !selectedSourceId) return callback({});
    desktopCapturer
      .getSources({ types: ["screen", "window"], thumbnailSize: { width: 0, height: 0 } })
      .then((sources) => {
        const src = sources.find((s) => s.id === selectedSourceId);
        callback(src ? { video: src } : {});
      })
      .catch(() => callback({}));
  });
}

function seed(file, fromName) {
  if (fs.existsSync(file)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.copyFileSync(path.join(seedDir, fromName), file);
}

/** Minimal .env parser: KEY=value lines, # comments, optional quotes. */
// SEC-14: keys typed into .env move to the OS key store (apps/desktop/secrets.js); real environment
// variables still win, as with .env.
function loadSecrets() {
  const { safeStorage } = require("electron");
  const { migrateSecrets } = require("./secrets.js");
  const secrets = migrateSecrets({
    envFile, storeFile: path.join(userData, "secrets.json"), log: logLine,
    fsx: { read: (p) => (fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null), write: (p, t) => fs.writeFileSync(p, t) },
    crypto: {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (s) => safeStorage.encryptString(s).toString("base64"),
      decrypt: (b) => safeStorage.decryptString(Buffer.from(b, "base64")),
    },
  });
  for (const [k, v] of Object.entries(secrets)) if (v && !(k in process.env)) process.env[k] = v;
}

// FreeLLMAPI (freellm.js): its settings section reads and changes the address, the model and the
// unified key. The key goes to the same encrypted store as the keys typed in .env; a page never gets it back.
/** Other assistants on this PC (Claude Code, Codex, Cursor) over MCP: off until the user switches it on. */
const ASSISTANTS_PORT = Number(process.env.FILOW_MCP_PORT || 4750);
let assistantServer;
const assistants = () => (assistantServer ||= require("./assistants.js").createAssistants({
  getSettings: () => settings,
  saveSettings,
  port: ASSISTANTS_PORT,
  version: app.getVersion(),
  logLine,
  facts: () => ({ offline, presenting: takeLive || slideShow.running, okFilow: Boolean(okFilow?.status()?.enabled) }),
  readPoints: () => fs.promises.readFile(scriptFile, "utf8").catch((err) => { if (err.code === "ENOENT") return ""; throw err; }),
  ask: (question) => okFilow?.askFromAssistant(question) ?? { answer: "off" },
  withdraw: (key) => okFilow?.withdrawAssistant(key),
  mayAsk: (on) => okFilow?.letAssistantAsk(on),
  signal: (kind, name) => okFilow?.assistantSignal(kind, name),
}));
let freeLlmSettings;
const freeLlm = () => (freeLlmSettings ||= require("./freellm.js").createFreeLlm({
  getSettings: () => settings,
  saveSettings,
  env: process.env,
  change: changeWebEnv,
  logLine: (line) => logLine(line),
  storeKey: (value) => {
    const { safeStorage } = require("electron");
    return require("./secrets.js").setSecret({
      storeFile: path.join(userData, "secrets.json"),
      fsx: { read: (p) => (fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null), write: (p, t) => fs.writeFileSync(p, t) },
      crypto: { available: () => safeStorage.isEncryptionAvailable(), encrypt: (s) => safeStorage.encryptString(s).toString("base64") },
    }, require("./freellm.js").KEY_NAME, value);
  },
}));

function loadEnv(file) {
  const { retiredDefault } = require("./env-defaults.js");
  const text = fs.readFileSync(file, "utf8");
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    // a model id an older .env.example seeded is not a choice: Filow's current default applies (env-defaults.js)
    if (key && val && !(key in process.env) && !retiredDefault(key, val)) process.env[key] = val;
  }
}

/** Adapter names that never carry the phone's Wi-Fi: VMs, Hyper-V/WSL switches, VPNs, Bluetooth. */
const VIRTUAL_IFACE = /virtual|vmware|vmnet|vethernet|hyper-v|wsl|docker|tailscale|zerotier|hamachi|loopback|bluetooth|npcap|host-only|virtualbox|vbox|tun|tap|wireguard|openvpn|cisco|anyconnect|globalprotect|fortissl|pulse/i;
const CGNAT_OR_VBOX = /^(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|192\.168\.56\.|169\.254\.)/;

/** Name of the interface that carries the default route (where the Wi-Fi usually is); "" when unknown. */
let defaultIfaceCache = null;
function defaultIface() {
  if (defaultIfaceCache !== null) return defaultIfaceCache;
  try {
    if (process.platform === "win32") {
      const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Get-NetRoute -DestinationPrefix 0.0.0.0/0 -ErrorAction SilentlyContinue | Where-Object { $_.NextHop -ne '0.0.0.0' } | Sort-Object RouteMetric, InterfaceMetric | Select-Object -First 1 -ExpandProperty InterfaceAlias"], { encoding: "utf8", timeout: 5000, windowsHide: true });
      defaultIfaceCache = out.trim();
    } else if (process.platform === "darwin") {
      const out = execFileSync("route", ["-n", "get", "default"], { encoding: "utf8", timeout: 3000 });
      defaultIfaceCache = (out.match(/interface:\s*(\S+)/) || [])[1] || "";
    } else {
      const out = execFileSync("sh", ["-c", "ip route show default 2>/dev/null | head -1"], { encoding: "utf8", timeout: 3000 });
      defaultIfaceCache = (out.match(/dev\s+(\S+)/) || [])[1] || "";
    }
  } catch {
    defaultIfaceCache = "";
  }
  return defaultIfaceCache;
}

/** Interfaces ranked for the phone: default-route adapter first, Wi-Fi next, real Ethernet, then the rest; virtual ones last. */
function rankedInterfaces() {
  const def = defaultIface();
  const isPrivate = (a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
  const score = (i) => {
    let s = 0;
    if (def && i.name === def) s += 100;
    if (/wi-?fi|wlan|wireless|en0/i.test(i.name)) s += 40;
    else if (/^ethernet\b|^eth|^en\d/i.test(i.name)) s += 20;
    if (isPrivate(i.address)) s += 10;
    if (VIRTUAL_IFACE.test(i.name) || CGNAT_OR_VBOX.test(i.address)) s -= 200;
    return s;
  };
  return interfaces()
    .map((i) => ({ ...i, score: score(i) }))
    .sort((a, b) => b.score - a.score);
}

function lanIp() {
  const fromEnv = (process.env.FILOW_MIRROR_HOST || "").trim();
  if (fromEnv) return fromEnv;
  if (settings.mirrorHost) return settings.mirrorHost;
  const ranked = rankedInterfaces();
  return ranked[0]?.address || "127.0.0.1";
}

// ---- Windows Firewall: the phone on the Wi-Fi can only reach the local servers (which run inside this
// process) when Filow.exe is allowed in. Adding the rule needs an administrator prompt, once.
const FIREWALL_RULE = "Filow";
function firewallStatus() {
  if (process.platform !== "win32") return "n/a";
  try {
    const query = [
      "$ErrorActionPreference='Stop'",
      "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)",
      "$policy=New-Object -ComObject HNetCfg.FwPolicy2",
      "$rules=@($policy.Rules | Where-Object { $_.ApplicationName -eq $env:FILOW_RULE_EXE } | Select-Object ApplicationName,Enabled,Direction,Action,Profiles,Protocol,LocalPorts)",
      "@{profiles=$policy.CurrentProfileTypes;rules=$rules} | ConvertTo-Json -Compress",
    ].join(";");
    const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", query], {
      encoding: "utf8", windowsHide: true, timeout: 5000, env: { ...process.env, FILOW_RULE_EXE: process.execPath },
    });
    const { profiles, rules } = JSON.parse(out);
    const exe = path.win32.normalize(process.execPath).toLowerCase();
    const permits = (rule, port) => {
      if (rule.Protocol === 256 || (rule.Protocol === 6 && (!rule.LocalPorts || rule.LocalPorts === "*"))) return true;
      return rule.Protocol === 6 && String(rule.LocalPorts).split(",").some(range => {
        const [start, end = start] = range.trim().split("-").map(Number);
        return start <= port && port <= end;
      });
    };
    const inbound = rules.filter(r => r.Enabled && r.Direction === 1 &&
      path.win32.normalize(r.ApplicationName).toLowerCase() === exe);
    if (inbound.some(r => r.Action === 0 && (r.Profiles & profiles) &&
      [PORT, SESSION_PORT].some(port => permits(r, port)))) return "blocked";
    return profiles && [PORT, SESSION_PORT].every(port => [1, 2, 4].every(profile =>
      !(profiles & profile) || inbound.some(r => r.Action === 1 && (r.Profiles & profile) && permits(r, port)))) ? "ok" : "missing";
  } catch {
    return "missing";
  }
}
function allowFirewall() {
  if (privateLaunch) return Promise.resolve(firewallStatus());
  if (process.platform !== "win32") return Promise.resolve("n/a");
  const exe = process.execPath;
  const args = `advfirewall firewall add rule name="${FIREWALL_RULE}" dir=in action=allow program="${exe}" enable=yes profile=any description="Filow: phone mirror and PowerPoint add-in on the local network"`;
  return new Promise((resolve) => {
    // The netsh arguments travel in an environment variable, never spliced into the PowerShell command,
    // so a quote or $ in the install path cannot become code (STANDARDS SEC-16).
    const p = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      "Start-Process -FilePath netsh -ArgumentList $env:FILOW_NETSH_ARGS -Verb RunAs -Wait -WindowStyle Hidden"],
    { windowsHide: true, stdio: "ignore", env: { ...process.env, FILOW_NETSH_ARGS: args } });
    p.on("exit", () => {
      const st = firewallStatus();
      logLine(`firewall rule: ${st}`);
      resolve(st);
    });
    p.on("error", () => resolve(firewallStatus()));
  });
}
// ---- Phone on another network: Cloudflare quick tunnel (README "Phone on another network") ----
// `cloudflared tunnel --url` gives a public https URL with no account. One tunnel for the
// web app (the mirror page) and one for the session relay. The QR then carries public URLs,
// so a phone on mobile data pairs like WhatsApp Web. Spend endpoints stay behind the engine
// token; pairing needs the 6-digit code and is rate limited.
const { spawn, execFile, execFileSync } = require("node:child_process");
const https = require("node:https");
const tunnels = { procs: [], web: "", session: "", state: "off", error: "" };
let publicLinkAttempt = null;
let toolPreparation = Promise.resolve();

/** Public-link state for the pairing dialog: off | downloading | connecting | on | error. */
function remoteStatus(state, error = "") {
  tunnels.state = state;
  tunnels.error = error;
  logLine(`public link: ${state}${error ? " " + error : ""}`);
  // `session` is the relay address a phone uses with `url`: the page needs both to redraw the pairing QR in place.
  const payload = { state, url: tunnels.web, session: tunnels.session, error };
  internalEvents.emit("remote:status", null, payload);
  if (state === "downloading") splashStatus(st("download"));
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send("remote:status", payload);
}

function cloudflaredPath() {
  const bundled = path.join(userData, "bin", process.platform === "win32" ? "cloudflared.exe" : "cloudflared");
  if (fs.existsSync(bundled)) return bundled;
  try {
    const found = execFileSync(process.platform === "win32" ? "where" : "which", ["cloudflared"], { encoding: "utf8" }).split(/\r?\n/)[0].trim();
    if (found) return found;
  } catch {
    /* not on PATH */
  }
  return null;
}

// The shared downloader: redirects, idle timeout, length check, and no partial file left on failure.
const { download } = require("./download");
// Every download Filow starts can be stopped by the user: one registry of the downloads in flight,
// keyed by a model id (model-files.js). wireModels() below registers the IPC that stops and deletes.
const modelFiles = require("./model-files");
const modelDownloads = modelFiles.createDownloads();

/** Official cloudflared binary from GitHub releases, into <userData>/bin. Asks first. */
// SEC-15: cloudflared is not code-signed, so the download must match the SHA-256 GitHub publishes for
// that release asset; a mismatch (or no published digest) deletes the file and stops.
async function verifyDownload(file, asset) {
  try {
    await require("./integrity.js").verifyGithubAsset(file, "cloudflare/cloudflared", asset);
    logLine(`cloudflared: ${asset} verified`);
  } catch (err) {
    fs.rmSync(file, { force: true });
    throw err;
  }
}
async function ensureCloudflared(win, attempt) {
  if (attempt.aborted) return null;
  const existing = cloudflaredPath();
  if (existing) return existing;
  const arch = process.arch === "arm64" ? "arm64" : "amd64";
  const base = "https://github.com/cloudflare/cloudflared/releases/latest/download/";
  const asset =
    process.platform === "win32" ? `cloudflared-windows-${arch}.exe` : process.platform === "darwin" ? `cloudflared-darwin-${arch}.tgz` : `cloudflared-linux-${arch}`;
  const { response } = await dialog.showMessageBox(win, {
    type: "question",
    buttons: [mt("tunnelDownload"), sharedText("common.cancel", menuLang())],
    defaultId: 1, cancelId: 1,
    title: mt("tunnelTitle"),
    message: mt("tunnelMessage"),
    detail: mt("tunnelDetail", { url: base + asset, folder: path.join(userData, "bin") }),
  });
  if (response !== 0 || attempt.aborted) return null;
  remoteStatus("downloading");
  const bin = path.join(userData, "bin");
  fs.mkdirSync(bin, { recursive: true });
  const dest = path.join(bin, process.platform === "win32" ? "cloudflared.exe" : "cloudflared");
  // Stop (models:cancel "cloudflared"): the transfer ends and the partial file is deleted (download.js).
  const signal = modelDownloads.begin("cloudflared");
  try {
    if (process.platform === "darwin") {
      const tgz = path.join(bin, asset);
      await download(base + asset, tgz, { signal });
      signal.throwIfAborted();
      await verifyDownload(tgz, asset);
      signal.throwIfAborted();
      execFileSync("tar", ["-xzf", tgz, "-C", bin]);
      fs.rmSync(tgz, { force: true });
    } else {
      const pending = dest + ".download";
      try {
        await download(base + asset, pending, { signal });
        signal.throwIfAborted();
        await verifyDownload(pending, asset);
        signal.throwIfAborted();
        fs.renameSync(pending, dest);
      } finally {
        fs.rmSync(pending, { force: true });
      }
    }
  } finally {
    modelDownloads.end("cloudflared", signal);
  }
  if (process.platform !== "win32") fs.chmodSync(dest, 0o755);
  return dest;
}

// On Windows the cloudflared we spawn can be a launcher (a Chocolatey or Scoop shim) that starts the
// real tunnel as its own child: killing only our PID left the tunnel running. Kill the whole tree.
// taskkill takes 0.2 to 1 s per process, and this thread also serves the app's pages: waiting for it
// froze a start whose public link failed by about 2.5 s (no internet, or Cloudflare refusing). So the
// kill is started and not waited for, except with `wait` at quit, where the process must not exit first.
function killTree(pid, { wait = false } = {}) {
  try {
    if (process.platform !== "win32") process.kill(pid);
    else if (wait) execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    else execFile("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true }, () => {});
    return true;
  } catch {
    return false;
  }
}
// A crash or forced close skips will-quit and leaves tunnels to our ports running (tunnels.js).
// Runs once at startup, before any tunnel of ours exists; the listing command is a fixed string.
// startTunnel waits for this sweep, so our own new tunnels can never be mistaken for stale ones.
let tunnelSweep = Promise.resolve();
function killStaleTunnels() {
  const { staleTunnelPids } = require("./tunnels.js");
  tunnelSweep = new Promise((resolve) => {
    const done = (err, out) => {
      if (!err) for (const pid of staleTunnelPids(out, [PORT, SESSION_PORT])) if (killTree(pid)) logLine(`tunnel: closed stale cloudflared ${pid}`);
      resolve();
    };
    if (process.platform === "win32") {
      execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
        "Get-CimInstance Win32_Process -Filter \"name='cloudflared.exe'\" | ForEach-Object { \"$($_.ProcessId)`t$($_.CommandLine)\" }"],
      { windowsHide: true, encoding: "utf8", timeout: 15000 }, done);
    } else {
      execFile("ps", ["-eo", "pid=,args="], { encoding: "utf8" }, (err, out) => done(err, String(out || "").replace(/^\s*(\d+)\s+/gm, "$1\t")));
    }
  });
}

function startTunnel(bin, port, signal, lost) {
  return tunnelSweep.then(() => new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const p = spawn(bin, ["tunnel", "--url", `http://127.0.0.1:${port}`, "--no-autoupdate"], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    tunnels.procs.push(p);
    let buf = "";
    const timer = setTimeout(() => reject(new Error(`cloudflared gave no URL for port ${port} within 40 s`)), 40_000);
    const detachOutput = () => {
      clearTimeout(timer);
      p.stdout.removeListener("data", onData);
      p.stderr.removeListener("data", onData);
    };
    const cancelled = () => { detachOutput(); reject(modelFiles.cancelError()); };
    const onData = (d) => {
      buf = buf.slice(-512) + d.toString();
      const m = buf.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (m) {
        detachOutput();
        resolve(m[0]);
      }
    };
    signal.addEventListener("abort", cancelled, { once: true });
    p.stdout.on("data", onData);
    p.stderr.on("data", onData);
    const failed = (err) => {
      detachOutput();
      signal.removeEventListener("abort", cancelled);
      reject(err);
      if (!signal.aborted) lost(err);
    };
    p.once("exit", code => {
      tunnels.procs = tunnels.procs.filter(child => child !== p);
      failed(new Error(`cloudflared exited (${code})`));
    });
    p.once("error", failed);
  }));
}

/** `wait` only at quit: see killTree. */
function stopTunnels({ wait = false } = {}) {
  publicLinkAttempt?.abort();
  publicLinkAttempt = null;
  modelDownloads.cancel("cloudflared");
  settings.remoteShare = false;
  for (const p of tunnels.procs) {
    if (!p.pid || !killTree(p.pid, { wait })) {
      try {
        p.kill();
      } catch {
        /* already gone */
      }
    }
  }
  tunnels.procs = [];
  tunnels.web = tunnels.session = "";
  tunnels.state = "off";
  if (quitting) return;
  return changeWebEnv({ FILOW_PUBLIC_WEB: null, FILOW_PUBLIC_SESSION: null, TRUST_PROXY: null });
}

/** Opening the panel reads the current link. Only its separate switch or the menu can change it. */
function linkForPairing() {
  return { state: tunnels.state, url: tunnels.web, session: tunnels.session, error: tunnels.error, wanted: Boolean(settings.remoteShare) };
}

async function setRemoteShare(win, on) {
  const finish = async (state, message = "") => {
    await stopTunnels();
    remoteStatus(state, message);
    buildMenu(win);
  };
  if (!on) return finish("off");
  if (publicLinkAttempt) return;
  publicLinkAttempt = new AbortController();
  const { signal } = publicLinkAttempt;
  const failed = async err => {
    if (signal.aborted) return;
    if (modelFiles.isCancelled(err)) return finish("off");
    const message = String(err.message || err);
    await finish("error", message);
    return errorWithReport(win, mt("tunnelFailed"), message);
  };
  try {
    if (offline) throw new Error(mt("tunnelOffline"));
    if (process.env.FILOW_SESSION_URL) throw new Error(mt("tunnelHosted"));
    const { response } = await dialog.showMessageBox(win, {
      type: "question", title: mt("tunnelTitle"), message: mt("tunnelTitle"), detail: mt("tunnelConsent"),
      buttons: [sharedText("pair.enablePublic", menuLang()), sharedText("common.cancel", menuLang())],
      defaultId: 1, cancelId: 1, noLink: true,
    });
    if (signal.aborted) return;
    if (response !== 0) return finish("off");
    settings.remoteShare = true;
    remoteStatus("connecting");
    buildMenu(win);
    // A cancelled download finishes closing its file before a new grant can prepare the same binary.
    const setup = toolPreparation.then(() => ensureCloudflared(win, signal));
    toolPreparation = setup.catch(() => {});
    const bin = await setup;
    if (signal.aborted) return;
    if (!bin) return finish("off");
    if (tunnels.state !== "connecting") remoteStatus("connecting");
    const [publicWeb, sess] = await Promise.all([startTunnel(bin, PORT, signal, failed), startTunnel(bin, SESSION_PORT, signal, failed)]);
    if (signal.aborted) return;
    await changeWebEnv({ FILOW_PUBLIC_WEB: publicWeb, FILOW_PUBLIC_SESSION: sess, TRUST_PROXY: "1" });
    if (signal.aborted) return;
    tunnels.web = publicWeb;
    tunnels.session = sess;
    remoteStatus("on");
    buildMenu(win);
  } catch (err) {
    await failed(err);
  }
}

/** Which address the QR carries on the LAN: auto, one of the interfaces, or FILOW_MIRROR_HOST from .env. */
function interfaces() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const i of list ?? []) if (i.family === "IPv4" && !i.internal) out.push({ name, address: i.address });
  }
  return out;
}


// ---- PowerPoint add-in on this PC (Windows): HTTPS on localhost + Office developer sideload ----
// Office loads task panes only over HTTPS and only from manifests it knows about. On Windows the
// supported way to register one without an admin catalog is the WEF\Developer registry key (what
// office-addin-dev-settings uses). So: a self-signed localhost certificate trusted by the current
// user, an HTTPS proxy on HTTPS_PORT in front of the two local servers, a manifest in userData,
// and the registry value. PowerPoint then shows "Filow" on the Home tab.
const net = require("node:net");
const HTTPS_PORT = Number(process.env.FILOW_HTTPS_PORT || 4749);
const certDir = path.join(userData, "certs");
const pfxFile = path.join(certDir, "localhost.pfx");
const pemKey = path.join(certDir, "localhost-key.pem");
const pemCert = path.join(certDir, "localhost.pem");
/** Office for Mac loads manifests dropped here (per user, no admin). */
const macWefDir = path.join(os.homedir(), "Library", "Containers", "com.microsoft.Powerpoint", "Data", "Documents", "wef");
const pptManifestFile = path.join(userData, "powerpoint", "manifest.xml");
let httpsProxy = null;
/** The engine page's current session (id + pairing code), served to local views over the HTTPS proxy. */
let currentSession = null;

function runPowerShell(script) {
  return new Promise((resolve, reject) => {
    const p = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script], { windowsHide: true });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("exit", (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(err.trim() || out.trim() || `powershell exited ${code}`))));
  });
}

function runCommand(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("exit", (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(err.trim() || out.trim() || `${cmd} exited ${code}`))));
  });
}

function haveCert() {
  return process.platform === "win32" ? fs.existsSync(pfxFile) && Boolean(settings.pfxPassword) : fs.existsSync(pemKey) && fs.existsSync(pemCert);
}

/**
 * Self-signed certificate for "localhost", trusted for the current user.
 * Windows: New-SelfSignedCertificate + CurrentUser\Root (one Windows prompt).
 * macOS: openssl + `security add-trusted-cert` into the login keychain (macOS asks for the password once),
 * the same thing office-addin-dev-certs does.
 */
async function ensureLocalhostCert() {
  if (haveCert()) return;
  if (process.platform === "darwin") {
    fs.mkdirSync(certDir, { recursive: true });
    await runCommand("openssl", [
      "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-sha256", "-days", "1825",
      "-keyout", pemKey, "-out", pemCert, "-subj", "/CN=localhost/O=Filow",
      "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1", "-addext", "extendedKeyUsage=serverAuth",
    ]);
    settings.certTrusted = false;
    saveSettings();
    return;
  }
  fs.mkdirSync(certDir, { recursive: true });
  settings.pfxPassword = crypto.randomBytes(12).toString("base64url");
  settings.certTrusted = false;
  saveSettings();
  const ps = `
$ErrorActionPreference = 'Stop'
$cert = New-SelfSignedCertificate -DnsName 'localhost','127.0.0.1' -CertStoreLocation 'Cert:\\CurrentUser\\My' -FriendlyName 'Filow localhost' -NotAfter (Get-Date).AddYears(5) -KeyExportPolicy Exportable -KeyAlgorithm RSA -KeyLength 2048
$pwd = ConvertTo-SecureString -String '${settings.pfxPassword}' -Force -AsPlainText
Export-PfxCertificate -Cert $cert -FilePath '${pfxFile.replace(/'/g, "''")}' -Password $pwd | Out-Null
Export-Certificate -Cert $cert -FilePath '${path.join(certDir, "localhost.cer").replace(/'/g, "''")}' | Out-Null
Write-Output $cert.Thumbprint`;
  await runPowerShell(ps);
}

/**
 * Trust the certificate for the current user. Adding to CurrentUser\Root always goes through a Windows
 * confirmation dialog, which PowerShell -NonInteractive refuses ("user interface not allowed"); certutil
 * shows the dialog itself. Tracked separately so a retry never skips it.
 */
async function ensureCertTrusted() {
  if (settings.certTrusted) return;
  if (process.platform === "darwin") {
    const keychain = path.join(os.homedir(), "Library", "Keychains", "login.keychain-db");
    await runCommand("security", ["add-trusted-cert", "-d", "-r", "trustRoot", "-k", keychain, pemCert]);
    settings.certTrusted = true;
    saveSettings();
    return;
  }
  if (process.platform !== "win32") return;
  const cer = path.join(certDir, "localhost.cer");
  if (!fs.existsSync(cer)) {
    // cer missing but pfx present (older install): re-export it from the user store
    await runPowerShell(`$c = Get-ChildItem Cert:\\CurrentUser\\My | Where-Object { $_.FriendlyName -eq 'Filow localhost' -or $_.FriendlyName -eq 'Intelliprompter localhost' } | Select-Object -First 1; if (-not $c) { throw 'certificate not found' }; Export-Certificate -Cert $c -FilePath '${cer.replace(/'/g, "''")}' | Out-Null`);
  }
  await runCommand("certutil.exe", ["-user", "-addstore", "Root", cer]);
  settings.certTrusted = true;
  saveSettings();
}

/** HTTPS → the local servers. /api/session* and /ws go to the relay; everything else to the web app.
 *  Only 127.0.0.1 can connect, so the LAN access password is added for the pane (it runs the engine). */
const proxyGuard = require("./proxy-guard");
function startHttpsProxy() {
  if (httpsProxy || !haveCert()) return false;
  const relay = (url) => url.startsWith("/ws/") || url.startsWith("/api/session");
  const hosted = Boolean(process.env.FILOW_SESSION_URL);
  const tls = process.platform === "win32" ? { pfx: fs.readFileSync(pfxFile), passphrase: settings.pfxPassword } : { key: fs.readFileSync(pemKey), cert: fs.readFileSync(pemCert) };
  const server = https.createServer(tls, (req, res) => {
    if (req.url === "/api/local/current-session") {
      // The PowerPoint pane joins the app's session: only its own pages get the code (proxy-guard.js), never
      // another program or a page of another site, though both can reach 127.0.0.1.
      if (!proxyGuard.fromOwnPage(req.headers, HTTPS_PORT)) { res.writeHead(403); res.end(); return; }
      const o = req.headers.origin;
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store", ...(o ? { "Access-Control-Allow-Origin": o, Vary: "Origin" } : {}) });
      res.end(JSON.stringify(currentSession ?? {}));
      return;
    }
    const toRelay = relay(req.url) && !hosted;
    if (toRelay && !proxyGuard.fromOwnPage(req.headers, HTTPS_PORT)) { res.writeHead(403); res.end(); return; }
    // X-Forwarded-For always: the relay never takes a request through here for a phone on the Wi-Fi.
    const headers = proxyGuard.forwardedHeaders(req.headers, { remoteAddress: req.socket.remoteAddress, targetHost: `127.0.0.1:${toRelay ? SESSION_PORT : PORT}`, password: toRelay ? process.env.ACCESS_PASSWORD : "", method: req.method, url: req.url });
    const up = http.request({ host: "127.0.0.1", port: toRelay ? SESSION_PORT : PORT, method: req.method, path: req.url, headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    up.on("error", () => {
      res.statusCode = 502;
      res.end("upstream unavailable");
    });
    req.pipe(up);
  });
  server.on("upgrade", (req, socket, head) => {
    const toRelay = relay(req.url) && !hosted;
    // A socket to the relay only from the proxy's own pages (browsers always send Origin on a WebSocket).
    if (toRelay && !proxyGuard.upgradeAllowed(req.headers, HTTPS_PORT)) {
      socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }
    const port = toRelay ? SESSION_PORT : PORT;
    const up = net.connect(port, "127.0.0.1", () => {
      let raw = `${req.method} ${req.url} HTTP/1.1\r\n`;
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        if (/^x-forwarded-for$/i.test(req.rawHeaders[i])) continue;
        raw += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
      }
      raw += `X-Forwarded-For: ${proxyGuard.forwardedHeaders(req.headers, { remoteAddress: req.socket.remoteAddress })["x-forwarded-for"]}\r\n`;
      up.write(raw + "\r\n");
      if (head.length) up.write(head);
      socket.pipe(up).pipe(socket);
    });
    up.on("error", () => socket.destroy());
    socket.on("error", () => up.destroy());
  });
  server.on("error", (err) => console.warn("https proxy:", err.message));
  server.listen(HTTPS_PORT, "127.0.0.1");
  httpsProxy = server;
  return true;
}

function writeLocalPptManifest() {
  const modulePath = packaged ? path.join(resources, "powerpoint-manifest.js") : path.join(resources, "powerpoint", "scripts", "manifest.js");
  const { buildManifest } = require(modulePath);
  if (!settings.manifestId) settings.manifestId = crypto.randomUUID();
  saveSettings();
  fs.mkdirSync(path.dirname(pptManifestFile), { recursive: true });
  fs.writeFileSync(pptManifestFile, buildManifest(`https://localhost:${HTTPS_PORT}`, { id: settings.manifestId }));
}

/** Registers the manifest with Office for the current user: HKCU key on Windows, the wef folder on macOS. */
async function registerPptManifest() {
  if (privateLaunch) return;
  if (process.platform === "darwin") {
    fs.mkdirSync(macWefDir, { recursive: true });
    fs.copyFileSync(pptManifestFile, path.join(macWefDir, "filow.manifest.xml"));
    return;
  }
  const key = "HKCU\\Software\\Microsoft\\Office\\16.0\\WEF\\Developer";
  await runPowerShell(`New-Item -Path 'Registry::${key}' -Force | Out-Null; New-ItemProperty -Path 'Registry::${key}' -Name 'Filow' -Value '${pptManifestFile.replace(/'/g, "''")}' -PropertyType String -Force | Out-Null`);
}

async function installPowerPointAddin(win, { silent = false } = {}) {
  if (privateLaunch) return false;
  if (process.platform !== "win32" && process.platform !== "darwin") {
    if (!silent) dialog.showMessageBox(win, { type: "info", title: "PowerPoint", message: mt("pptWinOnly") });
    return false;
  }
  try {
    await ensureLocalhostCert();
    await ensureCertTrusted();
    startHttpsProxy();
    writeLocalPptManifest();
    await registerPptManifest();
    settings.pptInstalled = true;
    saveSettings();
    buildMenu(win);
    if (!silent) dialog.showMessageBox(win, { type: "info", title: "PowerPoint", message: mt("pptInstalled") });
    return true;
  } catch (err) {
    settings.pptInstalled = false;
    saveSettings();
    if (!silent) await errorWithReport(win, mt("pptInstallFailed"), String(err.message || err));
    return false;
  }
}

async function uninstallPowerPointAddin(win) {
  if (privateLaunch) return;
  try {
    if (process.platform === "darwin") fs.rmSync(path.join(macWefDir, "filow.manifest.xml"), { force: true });
    else await runPowerShell(`Remove-ItemProperty -Path 'Registry::HKCU\\Software\\Microsoft\\Office\\16.0\\WEF\\Developer' -Name 'Filow' -ErrorAction SilentlyContinue`);
  } catch {
    /* already gone */
  }
  settings.pptInstalled = false;
  saveSettings();
  buildMenu(win);
  dialog.showMessageBox(win, { type: "info", title: "PowerPoint", message: mt("pptRemoved") });
}


// ---- Automatic updates (README "Automatic updates") ----
// electron-updater is bundled into vendor/electron-updater.js (workspace hoisting keeps it out of
// the asar otherwise). The feed is a PUBLIC GitHub repo that holds only the installers, because an
// app cannot read a private repo's releases without shipping a token. An explicit check starts
// the background download if an update exists. The user chooses when to restart.
const updatesEnabled = require("./package.json").updates !== false;
let updatesOffLogged = false;
function updatesOff() {
  if (updatesEnabled) return false;
  if (!updatesOffLogged) { logLine("update: Updates are off in this test build"); updatesOffLogged = true; }
  return true;
}
const updaterPolicy = require("./updater-policy.js");
let updater = null;
let updaterGuard = null;
/** Going back after an update that does not start (update-rollback.js). */
const rollback = require("./update-rollback").createRollback({
  dir: path.join(userData, "previous-version"),
  cacheFile: packaged ? require("./update-rollback").cachedInstaller({ resourcesPath: process.resourcesPath, localAppData: process.env.LOCALAPPDATA }) : "",
  version: app.getVersion(),
  logLine,
});
let mainStarted = false, startedTimer, portWasTaken = false;
/**
 * Filow quits. After a good start the kept version can go. A start that ended early says nothing about this
 * version when the port was taken or the user closed it at once; one that hung until the user gave up does.
 */
function startEnded() {
  if (mainStarted) rollback.good();
  else if (portWasTaken || (!startupFailureShown && performance.now() < 15_000)) rollback.closedEarly();
}
/** The first page is on screen, and for a while nothing ended the start: the kept version can go. */
function startedWell() {
  mainStarted = true;
  startedTimer = setTimeout(() => { if (mainStarted && !quitting) rollback.good(); }, 10_000);
}
/** Starts the kept installer and quits; a sentence when that was not possible. */
async function goBackAndQuit(previous) {
  startupTransition = true; // no window is open: that alone must not quit before the installer runs
  startupFailureShown = true; // and this start stays counted as a failed one
  if (!await rollback.goBack()) dialog.showErrorBox("Filow", mt("goBackFailed", { version: previous }));
  app.quit();
}
/** The last start of a new version ended with nothing on screen: offer the version before it, first of all. */
async function offerGoBack() {
  const previous = rollback.started();
  if (!previous) return false;
  logLine("update: the last start did not finish, offering the version before");
  try { settings.lang = JSON.parse(fs.readFileSync(settingsFile, "utf8")).lang; } catch { /* the system's language; loadSettings comes later */ }
  const { response } = await dialog.showMessageBox({ type: "warning", title: "Filow", message: mt("updateNoStart", { version: app.getVersion() }), detail: `${mt("updateNoStartDetail", { version: previous })} ${mt("goBackNote")}`, buttons: [mt("startAgain"), mt("goBack", { version: previous })], defaultId: 0, cancelId: 0, noLink: true });
  if (response !== 1) return false;
  await goBackAndQuit(previous);
  return true;
}
let updateState = { status: updatesEnabled ? "idle" : "disabled", version: "", error: "" };
// An update never interrupts a talk (SIGN-04). The page reports when a take starts and stops. An
// update that finishes downloading during a take, or while a PowerPoint slideshow runs, raises no
// notification and no dialog, and they are not shown later either: the page shows its "restart"
// banner once the take ends, the menu offers the restart, and the update is installed when the app
// quits.
let takeLive = false;
function setTakeLive(on) {
  const live = on === true; // the value comes from a page: anything else is not a take
  if (live === takeLive) return;
  takeLive = live;
  okFilow?.wakeReconcile?.();
  logLine(takeLive ? "take: live" : "take: ended");
}
// The page that reported the take is gone (another page loaded, it crashed, the window closed): the
// take went with it. Without this the flag would stay set and silence update prompts for good.
function endTakeWithPage(win) {
  const owner = win.webContents;
  const end = () => {
    setTakeLive(false);
    if (sttSession?.owner === owner) {
      const session = sttSession;
      sttSession = null;
      void session.dispose().catch(() => {});
    }
  };
  owner.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) end();
  });
  owner.on("render-process-gone", end);
  win.on("closed", end);
}

async function installUpdate() {
  if (!loadUpdater() || !updaterGuard || updateState.status !== "downloaded") {
    return { installed: false, reason: "none" };
  }
  return updaterGuard.install({ onQuit: false });
}

function loadUpdater() {
  if (updatesOff()) return false;
  if (updater !== null) return updater;
  try {
    const mod = require(path.join(__dirname, "vendor", "electron-updater.js"));
    updater = updaterPolicy.configureUpdater(mod.autoUpdater);
    updater.allowDowngrade = false;
    updater.logger = null;
    updaterPolicy.limitSilence(updater.httpExecutor);
    // The updater asks over a session of its own, which the window's filter (applyOffline) does not hold.
    updater.netSession.webRequest.onBeforeRequest({ urls: ["*://*/*"] }, (_details, callback) => callback({ cancel: offline }));
    updaterGuard = updaterPolicy.createUpdaterGuard({
      updater,
      app,
      isOffline: () => offline,
      fs,
      beforeInstall: (info) => rollback.keep(info.version),
      onLog: logLine,
      onRecalled: (info, _offered, { onQuit }) => {
        setUpdateState({ status: "none", version: "", error: "" });
        if (!onQuit && mainWin && !mainWin.isDestroyed()) {
          dialog.showMessageBox(mainWin, {
            type: "info",
            title: "Filow",
            message: mt("updateRecalled", { version: info.version }),
          });
        }
      },
      onUnconfirmed: (info, reason, { onQuit }) => {
        if (onQuit) setUpdateState({ status: "none", version: "", error: "" });
        else if (mainWin && !mainWin.isDestroyed()) {
          dialog.showMessageBox(mainWin, {
            type: "warning",
            title: "Filow",
            message: reason === "offline" ? mt("updateOffline") : mt("updateUnconfirmed", { version: info.version }),
          });
        }
      },
    });
    updater.on("checking-for-update", () => { if (!updaterGuard.isRechecking()) setUpdateState({ status: "checking" }); });
    updater.on("update-available", (info) => { if (!updaterGuard.isRechecking()) setUpdateState({ status: "downloading", version: info.version }); });
    updater.on("update-not-available", () => { if (!updaterGuard.isRechecking()) setUpdateState({ status: "none" }); });
    updater.on("error", (err) => {
      if (updaterGuard.isRechecking()) return;
      if (updateChecking && updateState.status !== "downloading") return; // checkForUpdates tries again, then reports
      setUpdateState(updateErrorState(err));
    });
    updater.on("download-progress", () => {}); // electron-updater looks at the cancel token only while someone listens
    updater.on("update-downloaded", (info) => {
      updaterGuard.recordDownloaded(info);
      setUpdateState({ status: "downloaded", version: info.version });
      if (takeLive || slideShow.running) {
        logLine("update: ready, no prompt (a take or a slideshow is live)");
        return;
      }
      // System notification as well, for when the app sits behind other windows.
      try {
        if (Notification.isSupported()) {
          const n = new Notification({ title: mt("updateReady", { version: info.version }), body: mt("updateReadyDetail"), icon: appIcon() });
          n.on("click", () => {
            if (mainWin && !mainWin.isDestroyed() && showWindow(mainWin, "main window")) mainWin.focus();
          });
          showWindow(n, "update notification");
        }
      } catch {
        /* no notification support */
      }
      if (mainWin && !mainWin.isDestroyed()) {
        dialog
          .showMessageBox(mainWin, {
            type: "info",
            buttons: [mt("updateRestart"), mt("updateLater")],
            defaultId: 0,
            title: "Filow",
            message: mt("updateReady", { version: info.version }),
            detail: mt("updateReadyDetail"),
          })
          .then(({ response }) => {
            if (response === 0) void installUpdate();
          });
      }
    });
  } catch (err) {
    updater = false;
    updaterGuard = null;
    setUpdateState({ status: "error", error: String(err.message || err) });
  }
  return updater;
}

function setUpdateState(next) {
  updateState = { ...updateState, ...next };
  logLine(`update: ${updateState.status}${updateState.version ? " " + updateState.version : ""}${updateState.error ? " " + updateState.error : ""}`);
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.send("update:status", { ...updateState, current: app.getVersion() });
    buildMenu(mainWin);
  }
}

const UPDATE_PAGE = "https://github.com/stefandsl/filow-releases/releases/latest";
function updateErrorState(err) {
  const code = updaterPolicy.networkErrorCode(err);
  return { status: "error", error: code || String((err && err.message) || err).slice(0, 200), network: Boolean(code) };
}
let updateChecking = false;
let updateDownload = null;
/** The updater downloads over a connection of its own, which the window's request filter does not hold. */
function stopUpdateDownload() {
  if (!updateDownload || updateState.status === "downloaded") return;
  updateDownload.cancel();
  updateDownload = null;
  setUpdateState({ status: "none", version: "", error: "" });
}
async function checkForUpdates({ manual = false } = {}) {
  if (updatesOff() || !manual) return;
  // Unpacked (--dir) builds ship no update feed: checking would only report an error.
  if (!packaged || !fs.existsSync(path.join(process.resourcesPath, "app-update.yml"))) {
    if (manual) dialog.showMessageBox(mainWin, { type: "info", title: "Filow", message: mt("updateInstalledOnly") });
    return;
  }
  if (offline) {
    if (manual) dialog.showMessageBox(mainWin, { type: "info", title: "Filow", message: mt("updateOffline") });
    return;
  }
  const u = loadUpdater();
  if (!u || updateChecking) return;
  updateChecking = true;
  // The tries can take most of a minute: a talk that started meanwhile gets no dialog, the page shows the result.
  const quiet = () => takeLive || slideShow.running || !mainWin || mainWin.isDestroyed();
  try {
    const r = await updaterPolicy.checkWithRetry(() => u.checkForUpdates(), { stopped: () => offline || quitting });
    updateDownload = r?.cancellationToken ?? null;
    r?.downloadPromise?.catch(() => {}); // the updater's own events report a failure
    if (offline) stopUpdateDownload(); // switched on while the feed was asked
    if (!quiet() && r && r.updateInfo && r.updateInfo.version === app.getVersion()) {
      dialog.showMessageBox(mainWin, { type: "info", title: "Filow", message: mt("updateNone", { version: app.getVersion() }) });
    }
  } catch (err) {
    if (offline || quitting) return setUpdateState({ status: "none", version: "", error: "" });
    const failed = updateErrorState(err);
    setUpdateState(failed);
    if (quiet()) return;
    void dialog.showMessageBox(mainWin, {
      type: "warning", title: "Filow", noLink: true,
      buttons: [mt("updateOpenPage"), mt("updateClose")], defaultId: 0, cancelId: 1,
      message: mt(failed.network ? "updateNoAnswer" : "updateFailed"),
      detail: failed.network ? `${mt("updateNoAnswerDetail")}\n\n${failed.error}` : failed.error,
    }).then((r) => { if (r?.response === 0) return openExternalSafe(UPDATE_PAGE); }).catch((e) => logLine(`update page: ${e?.message || e}`));
  } finally {
    updateChecking = false;
  }
}


// ---- Splash screen ----
let splash = null;
let splashShownAt = 0;
const SPLASH_MIN_MS = Number(process.env.FILOW_SPLASH_MIN_MS || 1800);
/** Plain-text startup log in userData (startup.log): which step ran, and any error the splash or link hit. */
// A crashed renderer leaves a dead window mid-talk. Reload it; the take's state lives in the main
// process and the session server, so the page picks it up again. At most 3 reloads a minute per
// window, so a page that crashes on load does not spin forever.
function watchLoadFailure(win, name) {
  require("./web-server").reloadOnLoadFailure(win, name, {
    appUrl: APP_URL,
    waitFor: () => waitFor(APP_URL + "/api/stt/status"),
    isQuitting: () => quitting || startupFailureShown,
    log: logLine,
  });
}
function reloadOnCrash(win, name) {
  watchLoadFailure(win, name);
  const recent = [];
  win.webContents.on("render-process-gone", (_e, d) => {
    if (quitting || d.reason === "clean-exit" || win.isDestroyed()) return;
    const now = Date.now();
    while (recent.length && now - recent[0] > 60_000) recent.shift();
    recent.push(now);
    if (recent.length > 3) return logLine(`CRASH ${name}: ${d.reason} again, not reloading (3 reloads in a minute)`);
    logLine(`CRASH ${name}: ${d.reason}, reloading`);
    setTimeout(() => { if (!win.isDestroyed()) win.webContents.reload(); }, 300);
  });
}

function logLine(msg) {
  try {
    fs.appendFileSync(path.join(userData, "startup.log"), `${new Date().toISOString()} ${msg}
`);
  } catch {
    /* ignore */
  }
}
function uiTheme() {
  const t = settings.theme === "light" || settings.theme === "dark" ? settings.theme : null;
  return t || (nativeTheme.shouldUseDarkColors ? "dark" : "light");
}
function showSplash() {
  const local = offline || (process.env.DECISION_PROVIDER || "").startsWith("clef-local");
  splash = new BrowserWindow({
    width: 460, height: 440, frame: false, resizable: false, show: false, alwaysOnTop: false, skipTaskbar: false,
    backgroundColor: uiTheme() === "dark" ? "#121212" : "#f6f7f9", title: "Filow",
    icon: appIcon(),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const lang = menuLang();
  // The page has no dictionary of its own: its texts come translated in the query.
  const q = new URLSearchParams({ v: app.getVersion(), theme: uiTheme(), lang, tagline: sharedText("app.tagline", lang),
    badge: sharedText(local ? "shell.splash.local" : "shell.splash.guard", lang) });
  splashShownAt = Date.now();
  guardNavigation(splash);
  splash.on("closed", () => (splash = null));
  // Shown at first paint (ready-to-show), not after the whole load; resolves once it is on screen.
  const w = splash;
  const shown = new Promise((resolve) => {
    const show = () => {
      // `splash === w`: a splash already closed (a start that failed before its first paint) is not shown late
      if (splash === w && !w.isDestroyed() && !w.isVisible()) {
        showAtStart(w, "splash");
        logLine(`splash shown (${Math.round(performance.now())} ms after process start)`);
      }
      resolve();
    };
    w.once("ready-to-show", show);
    w.loadFile(path.join(__dirname, "splash.html"), { query: Object.fromEntries(q) })
      .then(show)
      .catch((err) => { logLine(`splash failed: ${err && err.message ? err.message : err}`); resolve(); });
  });
  return shown;
}
function splashStatus(text, done = false) {
  if (!splash || splash.isDestroyed()) return;
  splash.webContents.executeJavaScript(`window.setStatus && window.setStatus(${JSON.stringify(text)}, ${done ? "true" : "false"})`).catch(() => undefined);
}
function closeSplash() {
  if (splash && !splash.isDestroyed()) splash.close();
  splash = null;
}
const st = (key) => sharedText(`shell.splash.${key}`, menuLang());

/**
 * Until 0.9.34 the Windows installer had a page of model names and wrote its ticks to
 * install-choices.json; the app then skipped its own setup. The installer no longer asks: what to
 * download is decided here, by the one rule the app uses (localai.js recommend). A file left by an
 * older installer is removed unread, so its list (made by another rule) is never followed.
 */
function dropInstallerChoices() {
  try {
    fs.rmSync(path.join(userData, "install-choices.json"), { force: true });
  } catch {
    /* read-only profile: the file is never read anyway */
  }
}


// ---- Presenting: follow the slide show and show the presenter overlay ----
const { watchSlideShow } = require("./slideshow");

/** Window/taskbar icon: on Windows the multi-size .ico (compact mark at small sizes), elsewhere the PNG. */
function appIcon() {
  return path.join(__dirname, "build", process.platform === "win32" ? "icon.ico" : "icon.png");
}

// ---- Dictation: speak into any app's text field, on this PC only (dictation.js, docs/okfilow/DICTATION.md) ----
let s1 = null;
/** The local runtime for S1-mini by Superwhisper (s1-runtime.js): started at the first English dictation. */
function s1Runtime() {
  s1 ||= require("./s1-runtime").createS1Runtime({ userData, logLine, onBytes: bytes => setupBytes(CLEANUP_MODEL, bytes), spawn: require("node:child_process").spawn, download: require("./download").download, sha256File: require("./integrity").sha256File, threads: () => Math.max(2, Math.min(6, Math.floor((require("./qa.js").qaHardware?.()?.cores ?? os.cpus().length) / 2))) });
  return s1;
}
app.on("will-quit", () => { if (s1) s1.stop(); });
/**
 * The welcome's setup step, the first-start dialog and Settings all end here: one download path
 * (s1-runtime.js fetchModel: resumable, pinned SHA-256). The wish is kept in settings.json until the file
 * is on this computer, so a setup done without a network is finished at a later start.
 */
function wantCleanupModel(why) {
  const store = {
    set(wanted) {
      if (Boolean(settings.cleanupModelWanted) === wanted) return;
      if (wanted) settings.cleanupModelWanted = true; else delete settings.cleanupModelWanted;
      try { saveSettings(); } catch (err) { logLine(`s1: wish not saved: ${err.message}`); }
    },
  };
  const result = require("./s1-runtime").wantModel(s1Runtime(), store, () => !offline);
  logLine(`s1: model wanted (${why}): ${result.started ? "download started" : result.reason}`);
  return result;
}
/**
 * Called when the dictation keys go down: S1-mini is loaded while the person speaks (about a second),
 * so the words can be cleaned when the keys go up. Only for someone who dictates in English; it holds
 * about 0.9 GB of memory and s1-runtime.js lets it go after ten minutes without a dictation.
 */
function warmS1() {
  try {
    const c = getDictation().cfg();
    const lang = c.language === "auto" ? sttLanguage() : c.language;
    if (c.enabled && c.cleanup && lang === "en") s1Runtime().warm();
    // The punctuation and capitals model, for someone who dictates in Italian, Russian, Romanian or Japanese.
    if (c.enabled && c.punctuate && require("./dictation-punctuate").LANGS.includes(lang)) truecaseRuntime().warm();
  } catch (err) { logLine(`s1: warm start skipped (${err && err.message ? err.message : err})`); }
}
let truecase = null;
/**
 * The local runtime for the punctuation and capitals model (truecase-runtime.js): a process of its own
 * (Electron utilityProcess), started at the first dictation in one of its languages.
 */
function truecaseRuntime() {
  truecase ||= require("./truecase-runtime").createTruecaseRuntime({
    userData, logLine,
    fork: (script) => require("electron").utilityProcess.fork(script, [], { serviceName: "Filow punctuation", stdio: "ignore" }),
    download: require("./download").download, sha256File: require("./integrity").sha256File,
  });
  return truecase;
}
app.on("will-quit", () => { if (truecase) truecase.stop(); });
/** Settings asked for the punctuation model: the same kept-until-here path as S1-mini (s1-runtime.js wantModel). */
function wantPunctuationModel(why) {
  const store = {
    set(wanted) {
      if (Boolean(settings.punctuationModelWanted) === wanted) return;
      if (wanted) settings.punctuationModelWanted = true; else delete settings.punctuationModelWanted;
      try { saveSettings(); } catch (err) { logLine(`truecase: wish not saved: ${err.message}`); }
    },
  };
  const result = require("./s1-runtime").wantModel(truecaseRuntime(), store, () => !offline);
  logLine(`truecase: model wanted (${why}): ${result.started ? "download started" : result.reason}`);
  return result;
}
let dictation = null;
function getDictation() {
  if (dictation) return dictation;
  const { ClipboardItem, BrowserWindow: BW, systemPreferences, dialog: dlg } = require("electron");
  dictation = require("./dictation").createDictation({
    text: (key) => sharedText(key, menuLang()),
    getSettings: () => settings,
    saveSettings,
    logLine,
    clipboard,
    ClipboardItem,
    BrowserWindow: BW,
    systemPreferences,
    dialog: dialogFor(dlg),
    openSystemSettings,
    screenReader: () => app.isAccessibilitySupportEnabled(),
    // The phrase models ("questions") are the ones made for short utterances; "auto" follows the speech language.
    modelReady: language => sttLocal.modelReady(userData, { use: "questions", language: language === "auto" ? sttLanguage() : language }),
    // Windows: our own small helper reads which window has the keyboard (program, window class, administrator,
    // password box) and sends the keys, so Filow knows whether Windows took them. Null on other systems.
    target: () => require("./dictation-target").loadTarget(),
    // English dictations are written out by S1-mini by Superwhisper on this PC (dictation-cleanup.js,
    // s1-runtime.js). Without the model or the runtime the step is skipped and the report says why.
    cleaner: require("./dictation-cleanup").createCleaner({ run: (body, signal) => s1Runtime().run(body, signal), ready: () => s1Runtime().ready(), budgetMs: () => 700 }),
    cleanupStatus: () => s1Runtime().status(),
    // Italian, Russian, Romanian, Japanese: marks and capitals where the recognizer left none (dictation-punctuate.js).
    punctuator: require("./dictation-punctuate").createPunctuator({ run: (lower, signal) => truecaseRuntime().run(lower, signal), ready: () => truecaseRuntime().ready() }),
    punctuateStatus: () => truecaseRuntime().status(),
    cleanupWarm: () => warmS1(),
    // Ctrl + V (Command + V on macOS) through OK Filow's own keyboard hook: uiohook-napi (MIT) sends it with
    // SendInput on Windows, CGEvent on macOS and XTest on X11. No shell, no PowerShell, no extra native module.
    sendPaste: hook => {
      const { UiohookKey: K } = require("./uiohook").loadUiohook();
      hook.keyTap(K.V, [process.platform === "darwin" ? K.Meta : K.Ctrl]);
    },
  });
  return dictation;
}
function dictationStatus() {
  const ok = okFilow ? okFilow.status() : null;
  return getDictation().status({ talkHotkey: ok ? ok.hotkey : "", hook: ok ? ok.hook === "hold" : false });
}

// ---- OK Filow: push-to-talk screen helper (okfilow.js, docs/BUDDY-PLAN.md) ----
let okFilow = null;
function startOkFilow() {
  if (okFilow) return;
  try {
    okFilow = require("./okfilow").createOkFilow({
      firstWindowShown: firstWindowShown.promise,
      withoutPresenterOverlay,
      // The answer's Copy buttons: a plain copy the user asked for (unlike dictation, it may go to clipboard history).
      // False when input is off (a test instance): clipboardFor then writes nothing, and the button must not say "Copied".
      copyText: (text) => { clipboard.writeText(text); return !INPUT_OFF; },
      appUrl: APP_URL,
      watchLoadFailure,
      getSettings: () => settings,
      saveSettings,
      iconPath: path.join(__dirname, "build", "icon.png"),
      logLine,
      sttLocal: sttLocal.forUse("questions", sttLanguage),
      userData,
      menuText: (k, vars) => mt(k, vars),
      // Phone questions wait in OK Filow's inbox; during a slide show nothing of them shows (okfilow-phone.js).
      slideShowRunning: () => slideShow.running,
      takeRunning: () => takeLive,
      openPreparedBoard: async () => {
        if (!await prompterActions?.send("lesson:board")) return false;
        if (showWindow(mainWin, "main window")) mainWin.focus();
        return true;
      },
      // A phone ignored three times in a row: the main window (it holds the session) switches its right to ask off.
      phoneAskOff: (id) => { void prompterActions?.send("okfilow:phoneAskOff", [id]); },
    // macOS: the plain-words prompt that opens the right System Settings pane (mac-permissions.js).
    askKeyboardPermission: require("./mac-permissions").createKeyboardPermissionPrompt({ dialog, systemPreferences, openSystemSettings, menuText: (k) => mt(k), logLine }),
      isOffline: () => offline,
      assistantUpdate: (key, state, text) => assistants().update(key, state, text),
      assistantAskOff: () => { void assistants().askOff(); },
      // A link from the OK Filow panel to one of Filow's own settings pages opens in the main window, where
      // the settings can be changed (the system browser has no desktop bridge). Never during a take.
      openAppPage: (url) => {
        if (!mainWin || mainWin.isDestroyed() || takeLive || !isAppPage(url)) return false;
        void mainWin.loadURL(url);
        if (showWindow(mainWin, "main window")) mainWin.focus();
        return true;
      },
      sttDownload: sttDownloadForTalk,
      downloads: modelDownloads,
      // a question found Ollama stopped: start it in the background, so the next question is answered
      onAnswerError: (failure) => { if (localAi.isOllamaStopped(failure)) startOllamaIfWanted("OK Filow found Ollama stopped", { needed: true }); },
      dictation: getDictation(),
    });
    okFilow.start();
  } catch (err) {
    okFilow = null;
    logLine(`okfilow failed to start: ${err && err.stack ? err.stack : err}`);
  }
}

// ---- Speech-to-text on this PC (stt.js + stt-worker.js) ----
// The spoken language (auto, en, it, ru, ro, ja) picks the model; the page sets it from Settings
// and with every take, and OK Filow's questions use the same one.
const sttLocal = require("./stt");
let sttSession = null;
let sttJob = null; // the download in flight or the last one that failed: {key, state, pct, error}
function sttLanguage() {
  return sttLocal.normaliseLanguage(settings.speechLanguage);
}
function setSttLanguage(language) {
  if (typeof language !== "string") return;
  const lang = sttLocal.normaliseLanguage(language);
  if (lang !== sttLanguage()) saveSettings({ ...settings, speechLanguage: lang });
}
function sttStatus() {
  return { ...sttLocal.speechStatus(userData, { language: sttLanguage(), job: sttJob }), running: Boolean(sttSession && sttSession.ready) };
}
let activeTransfer = null;
function setupBytes(name, bytes) {
  if (activeTransfer?.name === name && Number.isFinite(bytes)) activeTransfer.progress(bytes);
}
function showSetupProgress(state) {
  setupProgress = state;
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send("setup:progress", state);
}
let setupProgress = null, setupController = null, preparingSetup = false;
const OFFLINE_KEY = "offline.downloadDisabled";

function validSetupNames(names) {
  return Array.isArray(names) && names.length > 0 && names.every(n => typeof n === "string" &&
    (n === CLEANUP_MODEL || n === "nemotron-streaming" || Object.hasOwn(localAi.CATALOG, n) && localAi.CATALOG[n].ollama));
}

async function setupItems(names, running, live = false, signal) {
  const catalog = localAi.CATALOG;
  const needsRuntime = names.some(n => catalog[n]?.ollama);
  const modelsDir = process.env.OLLAMA_MODELS || path.join(os.homedir(), ".ollama", "models");
  const needsInstaller = needsRuntime && !(running ?? await localAi.ollamaVersion()) && !localAi.ollamaExe();
  return setupDownloads.quoteSetup(names, {
    catalog, speechBytes: sttStatus().downloadBytes, cleanupBytes: require("./s1-runtime").MODEL.bytes,
    installerUrl: needsInstaller && localAi.OLLAMA_DOWNLOADS[process.platform],
    platform: process.platform,
    request: live ? (url, options) => fetch(url, { ...options, signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]) }) : null,
    hasBlob: (digest, size) => {
      try { return fs.statSync(path.join(modelsDir, "blobs", digest.replace(":", "-"))).size === size; }
      catch { return false; }
    },
  });
}

function cancelSetup() {
  if (!settings.setupQueue) return;
  setupController?.abort();
  const id = activeTransfer?.downloadId;
  delete settings.setupQueue;
  showSetupProgress(null);
  saveSettings();
  if (id) models().cancel(id);
}

async function transferSetupItem(item, progress, signal) {
  signal.throwIfAborted();
  if (offline) throw Object.assign(Error("offline"), { key: "offline.downloadDisabled" });
  const transfer = activeTransfer = { name: item.name, progress }; // a stopped step may end after the next one began
  if (item.name === "nemotron-streaming") {
    if (sttStatus().model === "ready") return;
    transfer.downloadId = "speech";
    await sttDownload().catch(error => { throw Object.assign(error, { key: sttJob?.errorKey || "speech.downloadFailed" }); });
    if (sttStatus().model !== "ready") throw Object.assign(Error("speech download interrupted"), { key: sttJob?.errorKey || "speech.downloadFailed" });
  } else if (item.name === CLEANUP_MODEL) {
    transfer.downloadId = "cleanup";
    if (!await s1Runtime().fetchModel()) throw Error("cleanup download interrupted");
    delete settings.cleanupModelWanted;
  } else {
    if (item.name !== "ollama-installer" && !(Object.hasOwn(localAi.CATALOG, item.name) && localAi.CATALOG[item.name].ollama)) throw Error("Invalid setup item");
    transfer.downloadId = "ollama-installer";
    await startOllamaInstall({ resume: true });
    transfer.downloadId = null;
    signal.throwIfAborted();
    if (localAiState.state !== "ready") {
      const { state, code, command } = localAiState;
      throw Object.assign(Error("Ollama unavailable"), { runtime: { state, code, command } });
    }
    if (item.name === "ollama-installer") return;
    const response = await setupDownloads.waitForPull(async () => {
      signal.throwIfAborted();
      if (offline) throw Object.assign(Error("offline"), { key: "offline.downloadDisabled" });
      const secret = process.env.ACCESS_PASSWORD;
      const token = secret && require("./vendor/setup-auth").mintEngineToken(secret, "desktop-setup", 60000);
      return fetch(APP_URL + "/api/local/pull", {
        method: "POST", headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
        body: JSON.stringify({ name: item.name }), signal, redirect: "error",
      });
    });
    await setupDownloads.pullModel(response, progress, item.missing);
  }
}

async function resumeSetup(retry = false) {
  const queue = settings.setupQueue;
  if (setupController || !queue) return;
  const paused = queue.failure?.errorKey === OFFLINE_KEY && !offline; // Offline was the only reason it stopped
  if (queue.failure && !retry && !paused) { showSetupProgress(queue.failure); return; }
  delete queue.failure;
  setupController = new AbortController();
  const { signal } = setupController;
  try {
    if (!queue.items) {
      queue.items = await setupItems(queue.names);
      signal.throwIfAborted();
      delete queue.names;
      saveSettings();
    }
    if (!queue.next && !queue.checked && !offline) {
      // Use current registry sizes if tags or installer assets have changed since this build.
      // The packaged quote stays usable behind a proxy that refuses metadata requests.
      showSetupProgress({ name: queue.items[0]?.name, percent: 0, loaded: 0, total: setupDownloads.totalBytes(queue.items), seconds: null });
      try {
        const names = queue.items.map(item => item.name).filter(name => name !== "ollama-installer");
        queue.items = await setupItems(names, !queue.items.some(item => item.name === "ollama-installer"), true, signal);
        queue.checked = true;
      } catch { /* The transfer reports its own result. */ }
    }
    signal.throwIfAborted();
    await setupDownloads.runQueue(queue, async (item, progress) => {
      // An installer that runs is left to finish, but Stop and Offline do not wait for it.
      const stopped = new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
      await Promise.race([transferSetupItem(item, bytes => { if (!signal.aborted) progress(bytes); }, signal), stopped]);
      signal.throwIfAborted();
    }, () => saveSettings(), showSetupProgress);
    delete settings.setupQueue;
    saveSettings();
  } catch (error) {
    const why = signal.aborted ? signal.reason?.key : error.key; // the user's Stop has no key
    if (quitting || (signal.aborted && !why)) return;
    queue.failure = { name: queue.names?.[0] || queue.items?.[queue.next]?.name, loaded: 0, percent: 0, total: 0, seconds: null, ...setupProgress,
      failed: true, errorKey: why || "setup.itemFailed", runtime: error.runtime };
    showSetupProgress(queue.failure);
    saveSettings();
    logLine(`setup download stopped: ${error.message}`);
  } finally { activeTransfer = null; setupController = null; }
}
function sttBroadcast(channel, payload) {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(channel, payload);
}
// A talk gesture may start first-use setup. After a failure, only Retry starts another attempt.
function sttDownloadForTalk() {
  const status = sttStatus();
  if (status.model === "error") throw new Error(status.error);
  void sttDownload();
}
let sttDownloading = null;
let sttStops = 0; // times the user pressed Stop: a download queued before a Stop is dropped with it
/**
 * Downloads, with the user's consent given by the button, what the spoken language needs: the model
 * for following a talk, or with use "questions" the more accurate one for OK Filow questions.
 */
function sttDownload(use = "tracking") {
  const status = sttStatus();
  const key = use === "questions" ? status.questions.wanted : status.wanted;
  if (process.env.FILOW_OFFLINE === "1") {
    sttJob = { key, state: "error", pct: 0, error: sharedText("offline.downloadDisabled", menuLang()) };
    sttBroadcast("stt:status", sttStatus());
    return Promise.resolve();
  }
  if (sttDownloading) {
    // Stopped a moment ago and still closing its file: this click starts a fresh download when that one is gone.
    if (!modelDownloads.active("speech")) return sttDownloading.then(() => sttDownload(use));
    // Another language's model is still coming: fetch this one right after it instead of ignoring the click.
    // A Stop in between means "stop downloading": what was queued behind the stopped download goes with it.
    const stops = sttStops;
    if (sttJob && sttJob.key !== key) void sttDownloading.then(() => (sttStops === stops ? sttDownload(use) : undefined));
    return sttDownloading;
  }
  const signal = modelDownloads.begin("speech");
  sttDownloading = sttLocal
    .ensureAll(userData, sttLocal.requiredSpecs(key), (s) => {
      setupBytes("nemotron-streaming", s.bytes);
      if (s.state === "cancelled") {
        // Stop is the user's choice: back to "Download", no error kept, and the log says who stopped it.
        sttJob = null;
        sttStops += 1;
        logLine(`stt model ${s.model || key}: download stopped by the user, nothing kept on disk`);
      } else {
        sttJob = { key, state: s.state, pct: s.pct, errorKey: s.errorKey, error: s.state === "error" ? sharedText(s.errorKey, menuLang()) : "" };
        logLine(`stt model ${s.model || key}: ${s.state}${s.pct ? ` ${s.pct}%` : ""}${s.message ? ` ${s.message}` : ""}${s.error ? ` ${s.error}` : ""}`);
      }
      sttBroadcast("stt:status", sttStatus());
    }, { signal })
    .finally(() => {
      sttDownloading = null;
      modelDownloads.end("speech", signal);
    });
  return sttDownloading;
}
/**
 * The recognizers let go of their model files (the take's and OK Filow's own), so Windows can delete
 * them. With a key, only a recognizer that holds that model: deleting a model nobody uses must not
 * stop the others. They start again by themselves the next time someone speaks.
 */
async function releaseSpeechModels(key) {
  const holds = sttSession && (key === undefined || sttSession.modelKey === key);
  const mine = holds ? sttSession.dispose() : null;
  if (holds) sttSession = null;
  await Promise.all([mine, okFilow ? okFilow.releaseStt(key) : null]);
}
function wireStt() {
  appHandle("stt:status", () => sttStatus());
  appHandle("stt:language", (_e, language) => {
    setSttLanguage(language);
    return sttStatus();
  });
  appOn("stt:download", (_e, language, use) => {
    setSttLanguage(language);
    void sttDownload(use === "questions" ? "questions" : "tracking");
  });
  // Every speech model at once (the older button); one model goes through models:delete "speech:<key>".
  appHandle("stt:remove", async () => {
    modelDownloads.cancel("speech");
    if (sttDownloading) await sttDownloading;
    await releaseSpeechModels();
    sttJob = null;
    const freed = sttLocal.removeModel(userData);
    logLine(`stt: every speech model deleted by the user (${Math.round(freed / 1024 / 1024)} MB freed)`);
    sttBroadcast("stt:status", sttStatus());
  });
  appHandle("stt:start", async (e, language) => {
    setSttLanguage(language);
    if (!sttSession) {
      const id = require("./qa.js").isQaBuild(app) && process.env.FILOW_QA_TRACE_ID;
      const traceId = id && /^[a-f0-9-]{36}$/.test(id) && app.isPackaged && INPUT_OFF &&
        process.env.FILOW_USER_DATA_DIR ? id : undefined;
      sttSession = new sttLocal.SttSession(userData, logLine, { use: "tracking", getLanguage: sttLanguage, task: () => "tracking", traceId });
    }
    const wc = e.sender;
    sttSession.owner = wc;
    sttSession.onResult = (r) => !wc.isDestroyed() && wc.send("stt:result", { partial: r.partial, committed: r.committed, ...(r.trace && { trace: r.trace }) });
    sttSession.onError = (m) => !wc.isDestroyed() && wc.send("stt:result", { partial: "", committed: "", error: m });
    const out = await sttSession.start(typeof language === "string" ? language : "auto");
    sttBroadcast("stt:status", sttStatus());
    return out;
  });
  appOn("stt:feed", (_e, samples) => {
    if (sttSession) sttSession.feed(samples instanceof Float32Array ? samples : new Float32Array(samples));
  });
  appHandle("stt:stop", () => sttSession?.stop());
}

// ---- Models on this computer: installed, in use, stop a download, delete (model-control.js) ----
let modelControl = null;
function models() {
  const forget = (key, what) => {
    if (!settings[key]) return;
    delete settings[key];
    try { saveSettings(); } catch (err) { logLine(`${what}: wish not cleared: ${err.message}`); }
  };
  modelControl ||= require("./model-control").createModelControl({
    userData, logLine, downloads: modelDownloads, stt: sttLocal, tts: require("./tts"),
    speech: {
      language: sttLanguage,
      job: () => sttJob,
      clearJob: () => { sttJob = null; },
      downloading: () => sttDownloading,
      release: releaseSpeechModels,
      // a take that is running listens with this model: it is not pulled from under the speaker
      inTake: (key) => Boolean(takeLive && sttSession && sttSession.worker && sttSession.modelKey === key),
      loaded: () => [sttSession && sttSession.worker ? sttSession.modelKey : null, okFilow ? okFilow.sttLoaded() : null].filter(Boolean),
      changed: () => sttBroadcast("stt:status", sttStatus()),
    },
    voice: () => (okFilow ? okFilow.voiceModel() : null),
    okFilow: () => (okFilow ? okFilow.status() : null),
    dictation: () => getDictation().cfg(),
    cleanup: s1Runtime,
    punctuation: truecaseRuntime,
    clearWish: (kind) => (kind === "cleanup" ? forget("cleanupModelWanted", "s1") : forget("punctuationModelWanted", "truecase")),
  });
  return modelControl;
}
function wireModels() {
  appHandle("models:status", () => models().status());
  // Settings > Advanced changes where tasks run only with this (apps/web/lib/modelRoles/desktopAuth.ts)
  appHandle("desktop:token", () => desktopToken());
  appHandle("models:cancel", (_e, id) => {
    if (activeTransfer?.downloadId && activeTransfer.downloadId === id) {
      cancelSetup();
      return { ok: true, stopped: true };
    }
    return models().cancel(String(id));
  });
  appHandle("models:delete", (_e, id) => models().remove(String(id)));
}

// ---- Local AI: hardware scan, recommendation, unattended Ollama install (localai.js) ----
const localAi = require("./localai");
let localAiState = { state: "idle", pct: 0, error: "", version: "", command: "" };
let localAiHardware = null;
let localAiInstalling = null;
/** The hardware scan and its recommendation; a promise (the scan runs off the main thread), made once. */
function localAiInfo() {
  if (!localAiHardware) localAiHardware = localAi.hardwareScan().then((hw) => ({ ...hw, recommended: localAi.recommend(hw) }));
  return localAiHardware;
}
function setLocalAi(s) {
  setupBytes("ollama-installer", s.bytes);
  localAiState = s;
  logLine(`local AI: ${s.state}${s.pct ? ` ${s.pct}%` : ""}${s.code ? ` [${s.code}]` : ""}${s.error ? ` ${s.error}` : ""}`);
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send("localai:status", s);
}
/** What the start of Ollama writes in the startup log (the reason it did not start: exit code, the end of its own logs), masked like a report. */
function localAiLog(line) {
  let user = "";
  try { user = os.userInfo().username; } catch { /* no user info */ }
  logLine(`local AI: ${diag.redact(line, { home: os.homedir(), user })}`);
}
/** QA builds only: FILOW_QA_OLLAMA_EXE=<ollama.exe> stands in for the installed Ollama (with OLLAMA_URL on a spare port). */
function localAiDeps() {
  const qaExe = process.env.FILOW_QA_OLLAMA_EXE && require("./qa.js").isQaBuild(app) ? process.env.FILOW_QA_OLLAMA_EXE : "";
  return { log: localAiLog, ...(qaExe ? { findExe: () => qaExe } : {}) };
}
/**
 * Installs Ollama if it is missing, then starts it and waits for it. `startOnly`: never download, only
 * start an Ollama that is installed (when Filow opens, or when OK Filow finds it stopped).
 */
function startOllamaInstall({ startOnly = false, resume = false } = {}) {
  if (!startOnly && process.env.FILOW_OFFLINE === "1") {
    setLocalAi({ ...localAiState, state: "error", pct: 0, code: "", error: sharedText("offline.downloadDisabled", menuLang()) });
    return Promise.resolve();
  }
  if (localAiInstalling) return localAiInstalling;
  if (!startOnly && !settings.ollamaWanted) {
    // the user asked Filow for Ollama once: from now on Filow starts it when it opens
    settings.ollamaWanted = true;
    saveSettings();
  }
  // Stop (models:cancel "ollama-installer") ends the installer's download; an install that is running is left to finish.
  const signal = startOnly ? undefined : modelDownloads.begin("ollama-installer");
  // Once the download is over there is nothing left to stop: the installer that runs after it is left to finish.
  const onStatus = (s) => {
    if (signal && !["checking", "downloading"].includes(s.state)) modelDownloads.end("ollama-installer", signal);
    setLocalAi(s);
  };
  localAiInstalling = Promise.resolve()
    .then(() => localAi.installOllama(path.join(userData, "bin"), onStatus, { ...localAiDeps(), startOnly, resume, signal }))
    .catch((err) => {
      // whatever went wrong, the status may not stay on "starting"
      setLocalAi({ state: "error", pct: 0, code: "unexpected", error: String(err && err.message ? err.message : err), version: "", command: "" });
    })
    .finally(() => {
      localAiInstalling = null;
      if (signal) modelDownloads.end("ollama-installer", signal);
    });
  return localAiInstalling;
}
/**
 * An installed Ollama that is not answering is started in the background, without a question: when
 * Filow opens (only once the user has asked Filow for Ollama) and when OK Filow needed it and found
 * it stopped (`needed`). Nothing is downloaded here.
 */
function startOllamaIfWanted(why, { needed = false } = {}) {
  if ((!needed && !settings.ollamaWanted) || localAiInstalling || !localAi.ollamaIsLocal()) return;
  logLine(`local AI: start check (${why})`);
  void startOllamaInstall({ startOnly: true });
}
/** First start, on every platform and for every kind of install: offer the setup chosen for this hardware. */
async function offerLocalAi() {
  // V2 onboarding: the welcome asked in its "This computer" step (or the user skipped it); no second question.
  // The answer may come from an earlier launch that quit before getting here (settings.welcomeSetupAnswer).
  const saved = savedSetupAnswer(settings.welcomeSetupAnswer, localAi.CATALOG);
  if (!welcomeSetup.shown && saved) Object.assign(welcomeSetup, { shown: true, choice: saved.choice });
  delete settings.welcomeSetupAnswer; // main() saves settings (localAiOffered) right after this returns
  if (welcomeSetup.shown) {
    logLine(`local AI offer: answered in the welcome${welcomeSetup.choice ? "" : " (nothing to download)"}`);
    return welcomeSetup.choice;
  }
  const info = await localAiInfo();
  const rec = withCleanup(info.recommended, s1Runtime().status(), localAi.CATALOG);
  if (!rec.models.length) return null;
  const bytes = setupDownloads.totalBytes(await setupItems(rec.models));
  const tx = (key, vars) => sharedText(`shell.localAi.${key}`, menuLang(), vars);
  const machine = [tx("machine", { ram: info.ramGb }), info.gpu, info.freeGb >= 0 ? tx("free", { gb: info.freeGb }) : ""].filter(Boolean).join(" · ");
  const recommended = [tx("recommended", { models: rec.models.map((n) => sharedText(`catalog.${n}`, menuLang())).join(", ") }), rec.ollama ? tx("ollama") : ""].filter(Boolean).join("\n");
  // Owned by the splash when it is up: an unowned box opened behind the splash (seen 2026-11-09).
  const owner = splash && !splash.isDestroyed() ? splash : null;
  const options = {
    type: "question",
    title: tx("title"),
    message: tx("message", { device: tx(info.platform === "darwin" ? "mac" : "pc"), gb: Math.round(bytes / 1e8) / 10 }),
    detail: [machine, recommended, tx("after")].join("\n\n"),
    buttons: [tx("install"), tx("later")],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  };
  const { response } = owner ? await dialog.showMessageBox(owner, options) : await dialog.showMessageBox(options);
  logLine(`local AI offer: ${response === 0 ? "install" : "not now"}`);
  return response === 0 ? { models: rec.models, ollama: rec.ollama } : null;
}

const { createFloatingWindow, createPointsWindow } = require("./points-window");
let overlayWin = null;
let pictureCaptures = 0;
const protectPresenter = () => pictureCaptures > 0 || Boolean(settings.overlayHidden);
async function withoutPresenterOverlay(capture) {
  pictureCaptures++;
  try {
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.setContentProtection(true);
    return await capture(overlayWin);
  } finally {
    pictureCaptures--;
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.setContentProtection(protectPresenter());
  }
}
let stopSlideShowWatch = null;
let slideShow = { running: false, index: -1, total: 0, title: "" };

function overlayUrl(code = currentSession ? currentSession.code : "") {
  // The overlay is a compact phone-mirror view of the app's own session: it pairs with the app's per-launch key (preload appPairKey).
  return `${APP_URL}/mirror?compact=1&overlay=1${code ? `&code=${code}` : ""}`;
}

/**
 * A pairing code nobody has used yet. Codes are single use and a floating window spends one when it
 * joins, while the page renews its code only after a pairing it has to approve: so before a floating
 * window (re)joins, the page is asked for a new code (preload onNeedCode).
 */
let codeQueue = Promise.resolve();
function freshSessionCode() {
  // One at a time: a new code replaces the last one on the server, so the next window asks only once
  // the previous one has joined with its code (session:codeSpent) or after a few seconds.
  const turn = codeQueue.then(() => requestSessionCode());
  codeQueue = turn.then(() => waitInternal("codeSpent", 6000));
  return turn;
}
function waitInternal(event, timeoutMs) {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      internalEvents.off(event, done);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    internalEvents.on(event, done);
  });
}
async function requestSessionCode(timeoutMs = 2500) {
  const page = mainWin && !mainWin.isDestroyed() && mainWin.webContents.getURL().split(/[?#]/)[0];
  // Other workspaces keep their current page and the last reported session code.
  if (page !== APP_URL + "/" && page !== APP_URL + "/home") return currentSession?.code || "";
  let reply;
  const sent = await prompterActions?.send("session:needCode", [], () => {
    const before = currentSession?.code;
    reply = new Promise(resolve => {
      const done = code => {
        clearTimeout(timer);
        internalEvents.off("session:code", onCode);
        resolve(code);
      };
      const onCode = code => { if (code && code !== before) done(code); };
      const timer = setTimeout(() => done(""), timeoutMs);
      internalEvents.on("session:code", onCode);
    });
  });
  return sent ? reply : "";
}

let overlayOpening = null;
let overlayWanted = false;
function showOverlay() {
  overlayWanted = true;
  overlayOpening = overlayOpening || openOverlay().finally(() => (overlayOpening = null));
  return overlayOpening;
}
async function openOverlay() {
  const code = await freshSessionCode();
  if (!code || !overlayWanted) return;
  if (overlayWin && !overlayWin.isDestroyed()) {
    showWindow(overlayWin, "presenter overlay");
    overlayWin.loadURL(overlayUrl(code));
    return;
  }
  const b = settings.overlayBounds || {};
  overlayWin = createFloatingWindow(floatingDeps(), {
    name: "overlay",
    title: "Filow overlay",
    url: overlayUrl(code),
    bounds: { width: b.width || 440, height: b.height || 360, x: b.x, y: b.y },
    background: uiTheme() === "dark" ? "#121212" : "#f6f7f9",
    opacity: settings.overlayOpacity || 0.94,
    hidden: protectPresenter(),
    saveBounds: (bounds) => {
      settings.overlayBounds = bounds;
      saveSettings();
    },
    onClosed: () => (overlayWin = null),
  });
  buildMenu(mainWin);
}

// The points window for calls (points-window.js): the same floating window as the overlay, its own
// switch in the menu and in the Display panel, always left out of screen sharing where the system can.
function floatingDeps() {
  return { BrowserWindow, preload: path.join(__dirname, "preload.js"), reloadOnCrash, guardNavigation, onFocus: () => uiPreferences?.refresh() };
}
const pointsWindow = createPointsWindow({
  ...floatingDeps(),
  screen: { getAllDisplays: () => screen.getAllDisplays(), getPrimaryDisplay: () => screen.getPrimaryDisplay() },
  platform: process.platform,
  appUrl: APP_URL,
  sessionCode: () => (currentSession ? currentSession.code : ""),
  freshCode: () => freshSessionCode(),
  background: () => uiTheme() === "dark" ? "#121212" : "#f6f7f9",
  bounds: () => settings.pointsBounds,
  saveBounds: (bounds) => {
    settings.pointsBounds = bounds;
    saveSettings();
  },
  onChange: (open) => {
    if (mainWin && !mainWin.isDestroyed()) {
      buildMenu(mainWin);
      mainWin.webContents.send("points:changed", { open });
    }
  },
});

function hideOverlay() {
  overlayWanted = false;
  if (overlayWin && !overlayWin.isDestroyed()) overlayWin.close();
  overlayWin = null;
  buildMenu(mainWin);
}

function startSlideShowWatch() {
  if (stopSlideShowWatch) return;
  stopSlideShowWatch = watchSlideShow((s) => {
    const wasRunning = slideShow.running;
    slideShow = { running: Boolean(s.running), index: typeof s.index === "number" ? s.index : -1, total: Number(s.total || 0), title: String(s.title || "") };
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send("slideshow", slideShow);
    // Phone questions waiting: their count is held at zero while the slide show runs, and comes back after.
    if (slideShow.running !== wasRunning) okFilow?.publishPhoneCount?.();
    if (slideShow.running && !wasRunning && settings.overlayAuto !== false) showOverlay();
    if (!slideShow.running && wasRunning && settings.overlayAuto !== false) hideOverlay();
  });
}

/** Writes an Office manifest for the public HTTPS origin the pane is reachable at (README "PowerPoint add-in"). */
async function savePowerPointManifest(win) {
  const fromEnv = (process.env.PUBLIC_ORIGIN || "").trim();
  const origin = tunnels.web || (fromEnv.startsWith("https://") ? fromEnv : "");
  if (!origin) {
    dialog.showMessageBox(win, { type: "info", title: "PowerPoint", message: mt("pptNoOrigin") });
    return;
  }
  if (!settings.manifestId) {
    settings.manifestId = crypto.randomUUID();
    saveSettings();
  }
  const modulePath = packaged ? path.join(resources, "powerpoint-manifest.js") : path.join(resources, "powerpoint", "scripts", "manifest.js");
  const { buildManifest } = require(modulePath);
  const { filePath } = await dialog.showSaveDialog(win, {
    title: mt("pptManifest"),
    defaultPath: path.join(app.getPath("documents"), "Filow.manifest.xml"),
    filters: [{ name: "Office manifest", extensions: ["xml"] }],
  });
  if (!filePath) return;
  fs.writeFileSync(filePath, buildManifest(origin, { id: settings.manifestId }));
  dialog.showMessageBox(win, { type: "info", title: "PowerPoint", message: mt("pptSaved", { origin }) });
}

async function applyMirrorHost(win, host) {
  settings.mirrorHost = host;
  saveSettings();
  const ip = host || lanIp();
  await changeWebEnv({ FILOW_LAN_IP: ip, PUBLIC_ORIGIN: `http://${ip}:${PORT}` });
  buildMenu(win);
  win.reload();
}


// One per launch; never written anywhere. Only this app's window gets it (appHandle "desktop:token").
let desktopTokenValue = "";
const desktopToken = () => (desktopTokenValue ||= crypto.randomBytes(24).toString("base64url"));
/** safeStorage in the shape the web server's model-server passwords use (store.ts SecretBox). */
function secretBox() {
  const { safeStorage } = require("electron");
  return {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (s) => safeStorage.encryptString(s).toString("base64"),
    decrypt: (b) => safeStorage.decryptString(Buffer.from(b, "base64")),
  };
}

/** Where Filow's own servers listen: every interface for the phone on the Wi-Fi, this computer only in hosted mode. */
const serverHost = () => (SELF_TEST || process.env.FILOW_SESSION_URL ||
  (app.isPackaged && require("./qa.js").isQaBuild(app) && process.env.FILOW_PRIVATE_LAN !== "1") ? "127.0.0.1" : "0.0.0.0");
let web;
function changeWebEnv(changes) {
  if (web) return web.change(changes);
  require("./web-server").applyChanges(process.env, changes);
}
function startServers() {
  const hosted = Boolean(process.env.FILOW_SESSION_URL);
  const bind = serverHost();
  if (!hosted) {
    // LAN mode: gate the spend endpoints with a per-launch secret that only this window knows.
    process.env.ACCESS_PASSWORD = crypto.randomBytes(16).toString("base64url");
    process.env.AUTO_ACCEPT_LAN = "1"; // phones on this Wi-Fi join without a prompt; tunnel peers are asked
    // The app's own floating windows (overlay, points window) pair with this key instead (preload appPairKey):
    // loopback is never auto-accepted, since the HTTPS proxy and the tunnel come from this computer too.
    process.env.FILOW_APP_PAIR_KEY = crypto.randomBytes(24).toString("base64url");
    process.env.FILOW_LAN_IP = bind === "127.0.0.1" ? bind : lanIp();
  }
  process.env.PORT = String(PORT);
  process.env.HOSTNAME = bind;
  process.env.SESSION_PORT = String(SESSION_PORT);
  process.env.SESSION_HOST = bind;
  process.env.NODE_ENV = "production";
  process.env.FILOW_SCRIPT = scriptFile;
  process.env.PUBLIC_ORIGIN = `http://${process.env.FILOW_LAN_IP || "127.0.0.1"}:${PORT}`;
  const { createWebServer, serverLog } = require("./web-server");
  const qa = require("./qa.js").isQaBuild(app);
  const qaSocketLog = qa ? process.env.FILOW_QA_SOCKET_LOG || "" : "";
  const qaProbeOutbound = qa ? process.env.FILOW_QA_PROBE_SERVER_OUTBOUND || "" : "";
  web = createWebServer({
    fork: env => require("electron").utilityProcess.fork(path.join(__dirname, "web-server-child.js"), [], { env, stdio: "pipe" }),
    env: process.env, entry: webServer, token: desktopToken(), box: secretBox(),
    qa, qaSocketLog, qaProbeOutbound,
    blockModel: Boolean(process.env.FILOW_USER_DATA_DIR || INPUT_OFF || (packaged && qa)),
    output: serverLog(userData), log: logLine, fatal: failStartup,
  });
  if (!hosted) require(sessionServer);
  return web.start();
}

function waitFor(url, tries = 100) {
  return new Promise((resolve, reject) => {
    const attempt = (n) => {
      const retry = () => (n > 0 ? setTimeout(() => attempt(n - 1), 150) : reject(new Error(`server did not start: ${url}`)));
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      // A socket that connects but never answers would otherwise hold the splash forever.
      req.setTimeout(3000, () => req.destroy(new Error("timeout")));
      req.on("error", retry);
    };
    attempt(tries);
  });
}

// Startup stages go to startup.log so a launch that never shows its window says where it stopped,
// and a watchdog opens the window anyway instead of leaving the user on the splash.
let startupStage = "starting";
function stage(name) {
  startupStage = name;
  logLine(`startup: ${name} (${Math.round(performance.now())} ms)`);
}
const STARTUP_WATCHDOG_MS = 90000;

/**
 * Offline mode: every provider becomes local and the renderer can only reach this
 * machine (the local servers and Ollama). Toggled from the menu; the server-side
 * provider resolution reads the same flag through process.env.
 */
let offline = process.env.FILOW_OFFLINE === "1";
let changingOffline = false;
/** Keeps the menu's choice for the next start. A failed save must not stop the switch; the next save writes it. */
function rememberOffline(value) {
  settings.offline = value;
  try { saveSettings(); } catch (err) { logLine(`offline: choice not saved: ${err.message}`); }
}
/** Offline ends every download that runs. A first setup keeps its list and goes on once Filow is online (resumeSetup). */
function stopDownloads() {
  setupController?.abort(Object.assign(Error("offline"), { key: OFFLINE_KEY }));
  for (const id of modelDownloads.ids()) modelDownloads.cancel(id);
  s1?.cancelFetch();
  truecase?.cancelFetch();
  stopUpdateDownload();
}
async function applyOffline(win, value = process.env.FILOW_OFFLINE === "1") {
  // Offline holds from the press: new requests are refused and running work stops before the web server
  // answers. Online only counts once the web server has followed.
  if (!value) await changeWebEnv({ FILOW_OFFLINE: "" });
  offline = value;
  const filter = { urls: ["*://*/*", "ws://*/*", "wss://*/*"] };
  session.defaultSession.webRequest.onBeforeRequest(filter, (details, callback) => {
    if (!offline) return callback({});
    const host = (() => {
      try {
        return new URL(details.url).hostname;
      } catch {
        return "";
      }
    })();
    const local = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === process.env.FILOW_LAN_IP;
    // (the HTTPS proxy on localhost:HTTPS_PORT is covered by "localhost")
    callback({ cancel: !local });
  });
  // On macOS the app goes on without its window; whatever fails here, the rest, the server and the public link still follow.
  for (const follow of [
    () => { if (win && !win.isDestroyed?.()) win.webContents.send("offline", offline); }, // the prompter page ends a take whose microphone goes to the cloud
    () => { okFilow?.offlineChanged(); assistantServer?.offlineChanged(); },
    () => { if (value) stopDownloads(); },
  ]) try { follow(); } catch (err) { logLine(`offline: a part did not follow: ${err && err.message}`); }
  if (!value) return;
  await Promise.all([changeWebEnv({ FILOW_OFFLINE: "1" }), stopTunnels()]);
  remoteStatus("off");
  if (win) buildMenu(win);
}

// ---- Diagnostics: crashes go to startup.log; "Report a problem" makes a file the user saves ----
const diag = require("./diag");
// Filow sends nothing by itself: the report window (about.js) shows every line of the masked report and
// saves it to a file the user picks. It leaves this PC only when the user presses "Open an issue on
// GitHub" there, after the notice that issues are public (docs/okfilow/OUTBOUND.md row 16).
process.on("uncaughtException", (err) => logLine(`CRASH main: ${err && err.stack ? err.stack : err}`));
process.on("unhandledRejection", (err) => logLine(`CRASH main (promise): ${err && err.stack ? err.stack : err}`));
app.on("render-process-gone", (_e, _wc, d) => logLine(`CRASH renderer: ${d.reason} (exit ${d.exitCode})`));
app.on("child-process-gone", (_e, d) => logLine(`CRASH child ${d.type}${d.name ? " " + d.name : ""}: ${d.reason} (exit ${d.exitCode})`));

let lastTakeLog = "";
appOn("diag:takeLog", (_e, text) => {
  lastTakeLog = diag.lastWholeLines(String(text || ""), 4000);
});
appOn("diag:report", () => void reportProblem());
appOn("about:open", (_e, view) => void about().open(view === "report" ? "report" : "about"));

function readLog() {
  try { return fs.readFileSync(path.join(userData, "startup.log"), "utf8"); } catch { return ""; }
}

/** The report's sections (about.js titles them): system, the last take's log, the known lines at the end of startup.log, all masked. */
async function reportSections() {
  let gpu = "";
  try {
    const g = await app.getGPUInfo("basic");
    gpu = [...new Set((g.gpuDevice || []).map((d) => d.deviceString || `${d.vendorId}:${d.deviceId}`).filter(Boolean))].join(", ");
  } catch {
    /* no gpu info */
  }
  const system = [
    `Filow ${app.getVersion()} · Electron ${process.versions.electron} · ${process.platform} ${os.release()} ${process.arch}`,
    `${os.cpus()[0] ? os.cpus()[0].model : "cpu?"} · ${Math.round(os.totalmem() / 1024 ** 3)} GB RAM · GPU ${gpu || "?"}`,
    `settings: theme ${settings.theme || "system"}, lang ${menuLang()}, local AI ${settings.localAi ? "on" : "off"}, offline ${offline ? "on" : "off"}`,
  ].join("\n");
  // The user may send the file anywhere: mask live links, keys, addresses and the user's name first.
  let user = "";
  try { user = os.userInfo().username; } catch { /* no user info */ }
  const clean = (text) => diag.redact(text, { home: os.homedir(), user });
  // Dictation and keys (dictation-diag.js): the hook, the settings, this system and the last dictations
  // stage by stage. Names of programs and window classes, counts and times; never the dictated words.
  let dictationFacts;
  try {
    const ok = okFilow ? okFilow.status() : null;
    let mic = "unknown";
    try { mic = process.platform === "linux" ? "the system decides (no permission to ask for)" : `access ${systemPreferences.getMediaAccessStatus("microphone")}`; } catch { /* stays unknown */ }
    // How long OK Filow's microphone took to open in this run (okfilow-mic.js): a slow Windows audio service shows here.
    if (okFilow) mic = `${mic}; ${okFilow.micReport()}`;
    dictationFacts = getDictation().reportText({
      hook: { ready: Boolean(ok && ok.hook === "hold"), error: ok ? ok.hookError : "OK Filow did not start", failures: ok ? ok.hookFailures : 0, lastTryAt: ok ? ok.hookLastTryAt : 0, permission: ok ? ok.hookPermission : "" },
      mic,
    });
  } catch (err) {
    dictationFacts = `(not readable: ${err && err.message ? err.message : err})`;
  }
  return [
    { id: "system", text: system },
    // keep: short and the first thing an agent needs, so the issue link never cuts it
    { id: "dictation", text: clean(dictationFacts), keep: true },
    { id: "take", text: clean(diag.cutPersonal(lastTakeLog)) },
    { id: "log", text: diag.reportLines(readLog(), 6000, clean) || "(no log)" },
  ];
}

let aboutPages = null;
/** About and privacy, Report a problem (about.js): one local window, created on first use. */
function about() {
  aboutPages ||= require("./about").createAboutPages({
    BrowserWindow, ipcMain, dialog, clipboard, shell, openExternalSafe, logLine, fs, path,
    pageFile: path.join(__dirname, "about.html"), preload: path.join(__dirname, "about-preload.js"),
    lang: menuLang, theme: uiTheme, icon: appIcon,
    info: () => ({ version: app.getVersion(), electron: process.versions.electron, configFolder: userData, build: require("./package.json").sourceSha }),
    docsDir: packaged ? resources : path.join(resources, "..", "docs"),
    crashDir: path.join(userData, "Crashpad"), documentsDir: () => app.getPath("documents"),
    collectReport: reportSections,
    clearDiagnostics: () => {
      lastTakeLog = "";
      getDictation().diag.clear();
      diag.sweepDiagnostics(userData, { clear: true });
    },
    // QA builds only: the probe points the issue button at its own local page instead of GitHub
    issuePage: process.env.FILOW_QA_ISSUE_PAGE && require("./qa.js").isQaBuild(app) ? process.env.FILOW_QA_ISSUE_PAGE : undefined,
  });
  return aboutPages;
}

function reportProblem() {
  return about().open("report");
}
/** The two buttons of an error the user cannot fix from its dialog: close it, or open Report a problem. */
function reportButtons() {
  return [require("./about").textFor(menuLang()).close, mt("report")];
}
/** Such an error: what failed, the reason, and a button that leads to the report window (and from there to a GitHub issue). */
async function errorWithReport(win, message, detail) {
  const options = { type: "error", title: "Filow", message, detail, buttons: reportButtons(), defaultId: 0, cancelId: 0, noLink: true };
  try {
    const { response } = win && !win.isDestroyed() ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
    if (response === 1) reportProblem();
  } catch (err) {
    logLine(`error dialog "${message}" could not be shown: ${err && err.message ? err.message : err}`);
  }
}

function buildMenu(win) {
  const template = [
    {
      label: "Filow",
      submenu: [
        { label: sharedText("menu.welcome", menuLang()), click: () => void showWelcome() },
        { label: mt("configFolder"), click: () => shell.openPath(userData) },
        { label: mt("editEnv"), click: () => shell.openPath(envFile) },
        { label: mt("settings"), click: () => win.loadURL(APP_URL + "/settings") },
        { label: mt("offline"), type: "checkbox", checked: offline, enabled: !changingOffline, click: async (item) => {
          const value = item.checked;
          item.checked = offline;
          if (changingOffline) return;
          changingOffline = true;
          item.enabled = false;
          try {
            if (value) rememberOffline(true);
            await applyOffline(win, value);
            if (!value) {
              rememberOffline(false);
              void resumeSetup();
            }
          } finally {
            changingOffline = false;
            if (!quitting) buildMenu(win);
          }
        } },
        { type: "separator" },
        {
          label: tunnels.web ? mt("shareOn", { url: tunnels.web.replace("https://", "") }) : mt("share"),
          type: "checkbox",
          checked: Boolean(settings.remoteShare),
          click: (item) => void setRemoteShare(win, item.checked),
        },
        {
          label: mt("mirrorAddress"),
          submenu: [
            { label: mt("automatic", { ip: lanIp() }), type: "radio", checked: !settings.mirrorHost, click: () => applyMirrorHost(win, "") },
            ...rankedInterfaces().map((i) => ({ label: `${i.address}  (${i.name})${i.score < 0 ? mt("virtualIface") : ""}`, type: "radio", checked: settings.mirrorHost === i.address, click: () => applyMirrorHost(win, i.address) })),
            { type: "separator" },
            { label: mt("customHost"), enabled: false },
          ],
        },
        ...(process.platform === "win32" && !privateLaunch ? [{ label: mt("firewall"), click: () => void allowFirewall() }] : []),
        ...(!privateLaunch ? [settings.pptInstalled
          ? { label: mt("pptRemove"), click: () => void uninstallPowerPointAddin(win) }
          : { label: mt("pptInstall"), click: () => void installPowerPointAddin(win) }] : []),
        { label: mt("pptManifest"), click: () => void savePowerPointManifest(win) },
        { type: "separator" },
        {
          label: mt("overlayShow"),
          type: "checkbox",
          checked: Boolean(overlayWin && !overlayWin.isDestroyed()),
          click: (item) => (item.checked ? showOverlay() : hideOverlay()),
        },
        {
          label: mt(process.platform === "win32" ? "pointsWindow" : "pointsWindowPlain"), // only Windows reliably leaves it out of sharing (points-window.js)
          type: "checkbox",
          checked: pointsWindow.isOpen(),
          click: (item) => pointsWindow.set(item.checked),
        },
        {
          label: mt("overlayAuto"),
          type: "checkbox",
          checked: settings.overlayAuto !== false,
          click: (item) => {
            settings.overlayAuto = item.checked;
            saveSettings();
          },
        },
        {
          label: mt("overlayHidden"),
          type: "checkbox",
          checked: Boolean(settings.overlayHidden),
          click: (item) => {
            settings.overlayHidden = item.checked;
            okFilow?.updateInkProtection();
            saveSettings();
            if (overlayWin && !overlayWin.isDestroyed()) overlayWin.setContentProtection(protectPresenter());
          },
        },
        {
          label: mt("hideWindow"),
          type: "checkbox",
          checked: settings.contentProtection,
          click: (item) => {
            settings.contentProtection = item.checked;
            saveSettings();
            win.setContentProtection(item.checked);
          },
        },
        { type: "separator" },
        !updatesEnabled ? { label: mt("updatesOff"), enabled: false } : updateState.status === "downloaded"
          ? { label: mt("updateInstall", { version: updateState.version }), click: () => installUpdate() }
          : updateState.status === "downloading"
            ? { label: mt("updateDownloading", { version: updateState.version }), enabled: false }
            : updateState.status === "checking"
              ? { label: mt("updateChecking"), enabled: false }
              : { label: mt("updateCheck"), click: () => void checkForUpdates({ manual: true }) },
        { label: mt("about"), click: () => void about().open("about") },
        { label: mt("report"), click: () => void reportProblem() },
        { type: "separator" },
        // These act on the main window only when it (or no window) has the focus: Cmd+R in the About
        // window must not reload the main window in the middle of a take (macOS menus are app-wide).
        { label: mt("reload"), accelerator: "CmdOrCtrl+R", click: (_i, focused) => { if (!focused || focused === win) win.reload(); } },
        { label: mt("fullscreen"), accelerator: "F11", click: (_i, focused) => { if (!focused || focused === win) win.setFullScreen(!win.isFullScreen()); } },
        { label: mt("devtools"), accelerator: "CmdOrCtrl+Shift+I", click: (_i, focused) => { if (!focused || focused === win) win.webContents.toggleDevTools(); } },
        { type: "separator" },
        { label: mt("quit"), role: "quit" },
      ],
    },
    { role: "editMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// SEC-03: our pages get a Content-Security-Policy (apps/desktop/csp.js). FILOW_CSP_REPORT_ONLY=1 only
// reports violations, for checking a policy change before it is enforced.
function installCsp() {
  const { cspHeaders } = require("./csp.js");
  const ports = [PORT, SESSION_PORT, HTTPS_PORT];
  const reportOnly = process.env.FILOW_CSP_REPORT_ONLY === "1";
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    // The LAN address can change at runtime (network switch, "use this interface"), so read it per response.
    const lan = process.env.FILOW_LAN_IP || lanIp();
    callback({ responseHeaders: cspHeaders(details, ports, reportOnly, lan ? [lan] : []) });
  });
}

async function main() {
  if (await offerGoBack()) return;
  killStaleTunnels();
  installCsp();
  // Before the first window (the welcome tests the microphone): the microphone (audio only), screen
  // capture and notifications, for the app server's pages and the welcome window only (SEC-08).
  const pagePermissions = require("./page-permissions").createPagePermissions({ isAppPage, filePages: [welcomeUrl], permitted: permissionFor });
  session.defaultSession.setPermissionRequestHandler(pagePermissions.request);
  session.defaultSession.setPermissionCheckHandler(pagePermissions.check);
  let dailyRetention;
  try {
    seed(scriptFile, "script.md");
    const migrated = migrateLegacyProfile();
    seed(envFile, ".env.example");
    loadEnv(envFile);
    loadSecrets();
    aliasLegacyEnv();
    loadSettings();
    await freeLlm().apply(); // FreeLLMAPI: the address and model saved in Settings win over .env
    if (migrated) settings.profileMigrated = true;
    dropInstallerChoices();
    dailyRetention = require("./day-by-day-store").startDailyRetention(userData, () => logLine("daily: expiry unavailable"));
    app.once("will-quit", dailyRetention.stop);
    initializeUiPreferences();
    if (settings.welcomeCompleted !== true) {
      startupTransition = true;
      await showWelcome();
      if (quitting) return;
    }
    // Show the splash while the servers start.
    await Promise.race([showSplash(), new Promise((r) => setTimeout(r, 1500))]);
    startupTransition = false;
    splashStatus(st("servers"));
    stage("loading servers");
    // A port another program holds: the app server would end this whole process without a word, the
    // relay would leave the splash up for minutes. Say which port instead. With FILOW_SESSION_URL the
    // relay runs elsewhere and none is started here, so only the app port is needed. Asked where the
    // servers bind and on 127.0.0.1, where this window reaches them.
    const taken = await require("./ports").takenPorts(process.env.FILOW_SESSION_URL ? [PORT] : [PORT, SESSION_PORT], [...new Set([serverHost(), "127.0.0.1"])]);
    if (taken.length) {
      logLine(`startup: port ${taken.join(", ")} is held by another program`);
      failStartup(sharedText("shell.start.portTaken", menuLang(), { port: taken[0] })); // one port, one program: the sentence is singular
      return;
    }
    await startServers();
  } catch (err) {
    if (quitting) return;
    failStartup(err);
    return;
  }

  if (INPUT_OFF) logLine(OFF_LINE);
  if (HEADLESS) logLine(qaHeadless.HEADLESS_LINE);

  const qaScreenKey = INPUT_OFF && require("./qa.js").isQaBuild(app) && process.env.FILOW_OKF_QA_KEYS === "1";
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    backgroundColor: uiTheme() === "dark" ? "#121212" : "#f6f7f9",
    title: "Filow",
    show: false,
    icon: appIcon(),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, "preload.js"),
      additionalArguments: qaScreenKey ? ["--filow-qa-screen-key"] : [] },
  });
  mainWin = win;
  prompterActions = require("./prompter-actions").createPrompterActions(win, APP_URL, () => takeLive, () => {
    if (!win.isDestroyed()) void dialog.showMessageBox(win, { type: "info", title: "Filow", message: mt("prompterTimeout") });
  });
  appOn("prompter:ready", (event, state) => {
    if (event.sender === win.webContents) prompterActions.ready(event.senderFrame, state);
  });
  mainWasShown = false;
  const watchdog = setTimeout(() => {
    if (win.isDestroyed() || win.isVisible()) return;
    logLine(`startup watchdog: still at ${startupStage} after ${STARTUP_WATCHDOG_MS / 1000} s, showing the window`);
    closeSplash();
    showAtStart(win);
  }, STARTUP_WATCHDOG_MS);
  win.once("show", () => {
    mainWasShown = true;
    clearTimeout(watchdog);
  });
  reloadOnCrash(win, "main");
  endTakeWithPage(win);
  const qaEpoch = app.isPackaged && INPUT_OFF && process.env.FILOW_USER_DATA_DIR && require("./qa.js").isQaBuild(app)
    ? Date.parse(process.env.FILOW_QA_DAILY_TIME || "") : NaN;
  require("./day-by-day").wireDaily({ win, appHandle, appOn, origin: APP_URL, getStore: dailyRetention.getStore,
    hasGrant: key => settings.dailyModelGrant === key, saveGrant: key => saveSettings({ ...settings, dailyModelGrant: key }),
    recognizer: () => new sttLocal.SttSession(userData, () => {}, { use: "tracking" }), qaEpoch });
  win.on("focus", () => uiPreferences?.refresh());
  win.on("closed", () => { mainWin = null; aboutPages?.close(); }); // About must not keep Filow running alone
  // Full screen hides the frame and the menu: the page's bar at the top leaves it, minimises or closes (window-controls.js).
  forwardFullScreen(win);
  nativeTheme.themeSource = settings.theme === "light" || settings.theme === "dark" ? settings.theme : "system";
  // §6.2: the window is already filtered out of Screen Sense's own chooser; hiding it from every
  // capture is opt-in (menu) because it also blanks the user's own screenshots.
  win.setContentProtection(Boolean(settings.contentProtection));
  appHandle("offline:get", () => offline);
  await applyOffline(win);
  buildMenu(win);
  wireScreenSense();
  startSlideShowWatch();
  appHandle("slideshow:state", () => slideShow);
  appOn("overlay:close", (e) => (pointsWindow.owns(e.sender) ? pointsWindow.hide() : hideOverlay()));
  appOn("session:codeSpent", (e) => {
    // a floating window paired with the code on screen: the page shows a fresh one for the next device
    if (!mainWin || mainWin.isDestroyed() || e.sender === mainWin.webContents) return;
    internalEvents.emit("codeSpent");
    if (mainWin.webContents.getURL().split(/[?#]/)[0] === APP_URL + "/") void prompterActions?.send("session:needCode");
  });
  // A floating window whose code was spent (a crash reload loads the same URL) asks to join again; at
  // most once in 10 s per window, so a session that refuses every code cannot make it spin.
  const rejoinedAt = new Map();
  appOn("overlay:rejoin", (e) => {
    const now = Date.now();
    if (now - (rejoinedAt.get(e.sender.id) || 0) < 10_000) return;
    rejoinedAt.set(e.sender.id, now);
    if (pointsWindow.owns(e.sender)) void pointsWindow.reload();
    else if (overlayWin && !overlayWin.isDestroyed() && e.sender === overlayWin.webContents) void showOverlay();
  });
  appHandle("points:status", () => ({ open: pointsWindow.isOpen() }));
  appHandle("points:set", async (_e, on) => {
    await pointsWindow.set(on === true);
    return { open: pointsWindow.isOpen() };
  });
  startOkFilow();
  void assistants().apply(); // listens only when the user switched it on in Settings
  const { createAccount, buildAccountOrigin, signalledFetch } = require("./account");
  // Set at build time (-c.extraMetadata.accountOrigin); FILOW_ACCOUNT_ORIGIN only in a development run.
  const accountOriginNow = buildAccountOrigin({ packaged: app.isPackaged, pkgOrigin: require("./package.json").accountOrigin, envOrigin: process.env.FILOW_ACCOUNT_ORIGIN });
  const account = createAccount({
    origin: accountOriginNow, userData,
    // Every account request shows the "going outside" signal (kind `account`, docs/okfilow/OUTBOUND.md) while it is in flight.
    fetcher: signalledFetch(fetch, () => okFilow?.outboundSignal()),
    safeStorage: require("electron").safeStorage, openExternal: url => openExternalSafe(url),
    offline: () => process.env.FILOW_OFFLINE === "1",
  });
  for (const action of ["status", "begin", "poll", "cancel", "signOut", "checkout", "portal"]) {
    appHandle(`account:${action}`, event => {
      if (event.sender !== mainWin?.webContents || new URL(event.sender.getURL()).pathname !== "/account") throw new Error("Denied");
      return action === "checkout" || action === "portal" ? account.billing(action) : account[action]();
    });
  }
  // Whether this build has accounts at all (no network call): the pages hide their link to /account when not.
  const ACCOUNT_LINK_PAGES = ["/tour", "/settings/local", "/account"];
  appHandle("account:configured", event => {
    if (event.sender !== mainWin?.webContents || !ACCOUNT_LINK_PAGES.includes(new URL(event.sender.getURL()).pathname)) throw new Error("Denied");
    return Boolean(accountOriginNow);
  });
  appHandle("tour:mark", (event, rect) => {
    if (event.sender !== mainWin?.webContents) throw new Error("Denied");
    if (rect === null) { okFilow.clearPractice(); return true; }
    if (new URL(event.sender.getURL()).pathname !== "/tour") throw new Error("Denied");
    const mark = require("./tour").practiceMark(rect, mainWin.getContentBounds(), event.sender.getZoomFactor());
    if (!mark) throw new Error("Invalid practice target");
    okFilow.practice(mark);
    return true;
  });
  let lesson, lessonDriver, lessonOwner, lessonKeyBound = false;
  const lessonStopKey = "Control+Shift+F12";
  const interruptLesson = () => {
    okFilow?.clearLessonDraft?.();
    lesson?.interrupt();
    if (lessonKeyBound) globalShortcut.unregister(lessonStopKey);
    lessonKeyBound = false;
  };
  const stopLesson = () => {
    const turn = lesson?.view().turn;
    if (turn) lesson.stop(lessonOwner, turn);
    interruptLesson();
    if (!win.isDestroyed()) win.webContents.send("lesson:stopped");
  };
  win.on("blur", () => lesson?.blur());
  win.on("closed", interruptLesson);
  win.webContents.on("render-process-gone", interruptLesson);
  win.webContents.on("did-start-navigation", (_event, _url, inPage, mainFrame) => {
    if (mainFrame && !inPage) interruptLesson();
  });
  appHandle("lesson:control", async (event, action, turn, payload) => {
    if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame || new URL(event.senderFrame.url).pathname !== "/") throw new Error("Denied");
    const owner = String(event.sender.id) + "/" + String(event.senderFrame.routingId);
    if (action === "prepare") {
      if (!win.isFocused() || lessonKeyBound || process.platform !== "win32") return { phase: "held" };
      lessonKeyBound = globalShortcut.register(lessonStopKey, stopLesson);
      if (!lessonKeyBound) return { phase: "held" };
      const { createLesson, lessonJournal, electronDriver } = require("./okfilow-lesson");
      lessonOwner = owner;
      lesson = createLesson({ driver: lessonDriver ??= electronDriver(), speakerAvailable: () => Boolean(okFilow?.lessonWakeAvailable()), focused: () => !win.isDestroyed() && win.isFocused(), journal: lessonJournal(userData) });
      okFilow?.bindLessonSpeaker(lesson);
      return lesson.prepare(owner);
    }
    if (!lesson || owner !== lessonOwner) return { phase: "idle" };
    if (action === "state") return lesson.view();
    if (action === "talk" && win.isFocused() && lesson.view().phase === "ready" && lesson.view().turn === turn) {
      const opened = okFilow?.openLessonAsk(turn, words => {
        if (win.isDestroyed() || lesson?.view().phase !== "ready" || lesson.view().turn !== turn) return;
        win.webContents.send("lesson:draft", turn, words);
        if (showWindow(win, "main window")) win.focus();
      });
      return opened ? lesson.view() : { ...lesson.view(), micUnavailable: true };
    }
    if (action === "observe") {
      const previous = lesson.view().phase;
      const result = await lesson.observe(owner, turn);
      if (previous === "guiding" && result.phase === "explained" && lesson.view().turn === turn
          && !win.isDestroyed() && showWindow(win, "main window")) win.focus();
      return result;
    }
    if (action === "reconcile") return lesson.reconcile(owner, turn);
    if (action === "stop" && (!turn || lesson.view().turn === turn)) { stopLesson(); return { phase: "idle" }; }
    if (action === "confirmPresenter") return lesson.confirmPresenter(owner, turn, payload);
    if (action === "request") return lesson.request(owner, turn, payload);
    if (action === "approve" && turn === payload?.turn) return lesson.approve(owner, payload);
    return { phase: "held" };
  });
  // The page names a language, the shell picks the sentence: a page of the main window cannot hand the
  // assistant (which may take a screenshot and send it to the provider the user said yes to) its own words.
  appHandle("tour:ask", (event, lang) => {
    if (event.sender !== mainWin?.webContents || new URL(event.sender.getURL()).pathname !== "/tour" || !isLang(lang)) throw new Error("Denied");
    return okFilow.askPractice(sharedText("tour.question", lang));
  });
  appHandle("tour:done", event => {
    if (event.sender !== mainWin?.webContents) throw new Error("Denied");
    settings.practicePending = false; delete settings.practiceNext; saveSettings(); okFilow.clearPractice();
  });
  // The practice mark sits over a button of this window: it goes when the window moves, changes size,
  // hides or loads another page (a reload never runs the page's own cleanup).
  for (const gone of ["move", "resize", "hide", "minimize"]) win.on(gone, () => okFilow.clearPractice());
  win.webContents.on("did-navigate", () => okFilow.clearPractice());
  win.on("closed", () => okFilow?.dispose());
  // Replay the default shortcut inside the isolated QA window without registering a system shortcut.
  if (qaScreenKey) {
    appOn("qa:screenHotkey", event => {
      if (event.sender === win.webContents && settings.screenHotkey === DEFAULT_HOTKEY) onScreenHotkey();
    });
  }
  const hk = registerHotkey();
  if (!hk.ok) console.warn("Screen Sense hotkey:", hk.error);
  if (settings.profileMigrated) {
    delete settings.profileMigrated;
    saveSettings();
    void refreshPptRegistrationAfterMigration();
  }
  guardNavigation(win);

  await loadFirstPage(win);
}

async function loadFirstPage(win) {
  try {
    stage("waiting for servers");
    await waitFor(APP_URL + "/api/stt/status");
    if (!process.env.FILOW_SESSION_URL) await waitFor(`http://127.0.0.1:${SESSION_PORT}/health`);
    stage("servers answering");
    const choices = settings.localAiOffered ? null : await offerLocalAi();
    settings.localAiOffered = true;
    if (choices && !settings.setupQueue) {
      settings.setupQueue = { names: choices.models, next: 0 };
    }
    saveSettings();
    if (settings.setupQueue) void resumeSetup();
    else startOllamaIfWanted("Filow opened");
    if (settings.cleanupModelWanted && !settings.setupQueue?.items?.some(i => i.name === CLEANUP_MODEL) && !settings.setupQueue?.names?.includes(CLEANUP_MODEL)) wantCleanupModel("still pending");
    if (settings.punctuationModelWanted) wantPunctuationModel("still pending");
    const browserModels = choices?.models.filter(n => n === "whisper-base" || n === "whisper-small");
    const { page, saveNext } = require("./tour").launchPage({ models: browserModels }, settings.practicePending, settings.practiceNext);
    if (saveNext) {
      settings.practiceNext = saveNext;
      saveSettings();
    }
    stage("loading first page");
    await win.loadURL(APP_URL + page);
    stage("first page loaded");
    splashStatus(st("ready"), true);
    const wait = Math.max(400, SPLASH_MIN_MS - (Date.now() - splashShownAt));
    setTimeout(() => {
      closeSplash();
      if (!win.isDestroyed()) showAtStart(win);
      startedWell();
      firstWindowShown.resolve();
      logLine(`main window shown (${Math.round(performance.now())} ms after process start)`);
    }, wait);
    if (!privateLaunch && (process.platform === "win32" || process.platform === "darwin")) {
      if (settings.pptInstalled) {
        startHttpsProxy();
        if (!fs.existsSync(pptManifestFile)) writeLocalPptManifest();
      }
    }
  } catch (err) {
    if (quitting) return;
    failStartup(err);
  }
}

/**
 * A start that cannot go on. The reason goes to startup.log first: the error box blocks the whole
 * process until someone clicks it, so a test run, or a user who closes it, would otherwise have no
 * trace (a package built without the session server bundle sat on the splash for minutes this way).
 */
let startupFailureShown = false;
function failStartup(err) {
  if (SELF_TEST) return logLine(`self-test: ${err && err.stack ? err.stack : err}`); // no box: its check of the servers fails
  if (quitting || startupFailureShown) return;
  startupFailureShown = true;
  mainStarted = false; // whatever was on screen: this start did not go well, so the version before stays at hand
  clearTimeout(startedTimer);
  web?.stop();
  const text = String(err && err.stack ? err.stack : err);
  logLine(`startup failed at ${startupStage}: ${text}`);
  // The box below blocks this thread and a window only closes once the thread is free: hide the splash
  // first, or it stays on screen behind the box, still saying that Filow is starting.
  if (splash && !splash.isDestroyed()) splash.hide();
  closeSplash();
  // `err` is an error or a ready sentence for the user. Most reasons are not theirs to fix (a taken port
  // is the exception, and its sentence says what to do): next to closing, the box offers Report a problem, whose window has the
  // start-up log with this reason in it and the button that opens a GitHub issue. Filow quits when that
  // window closes. If the box or the window cannot be made, the plain error box and quit, as before.
  // After an update the version before it is one click away (update-rollback.js); not for a taken port (a ready
  // sentence, not an error), which another version would find taken too.
  portWasTaken = typeof err === "string";
  const previous = portWasTaken ? "" : rollback.previous();
  let report = false;
  try {
    const choice = dialog.showMessageBoxSync({ type: "error", title: "Filow", message: "Filow failed to start", detail: previous ? `${text}\n\n${mt("goBackNote")}` : text, buttons: [...reportButtons(), ...(previous ? [mt("goBack", { version: previous })] : [])], defaultId: 0, cancelId: 0, noLink: true });
    if (choice === 2) return void goBackAndQuit(previous);
    report = choice === 1;
  } catch (boxErr) {
    logLine(`startup failed: the report offer could not be shown: ${boxErr && boxErr.message ? boxErr.message : boxErr}`);
    dialog.showErrorBox("Filow failed to start", text);
  }
  if (report) {
    try {
      startupTransition = true; // the splash just closed: its window-all-closed must not quit under the report window
      const win = reportProblem();
      win.once("closed", () => app.quit());
      win.webContents.once("did-fail-load", () => app.quit()); // a window that cannot show must not keep Filow running unseen
      return;
    } catch (winErr) {
      logLine(`startup failed: the report window could not be opened: ${winErr && winErr.message ? winErr.message : winErr}`);
    }
  }
  app.quit();
}

app.setAppUserModelId(privateAppId || "com.intelliprompter.app");
/** Instead of main(): no window, menu, tray or shortcut is made, and every permission a page asks for is refused. */
async function selfTest() {
  startupTransition = true; // its hidden windows come and go: the last one closing must not quit
  const { allChecks, refusePermissions, runChecks, TIMEOUT_MS } = require("./self-test");
  const leave = (code) => { web?.stop(); app.exit(code); };
  setTimeout(() => { logLine("self-test: not done in time"); leave(1); }, TIMEOUT_MS + 10_000); // runChecks ends by itself before that, with its result
  installCsp();
  refusePermissions(session.defaultSession);
  const checks = allChecks({
    BrowserWindow, dir: SELF_TEST.dir, appUrl: APP_URL, sessionUrl: `http://127.0.0.1:${SESSION_PORT}`, answers: waitFor,
    fork: (script) => require("electron").utilityProcess.fork(script, [], { serviceName: "Filow punctuation", stdio: "ignore" }),
    start: async () => {
      const taken = await require("./ports").takenPorts([PORT, SESSION_PORT], ["127.0.0.1"]);
      if (taken.length) throw new Error(`port ${taken.join(", ")} is held by another program`);
      seed(scriptFile, "script.md");
      await startServers();
    },
  });
  const info = { version: app.getVersion(), sourceSha: require("./package.json").sourceSha || "", platform: process.platform, arch: process.arch };
  try { leave(await runChecks({ dir: SELF_TEST.dir, checks, log: logLine, info })); }
  catch (err) { logLine(`self-test: ${err.stack || err}`); leave(1); } // a full disk: no result.json
}
if (firstInstance) app.whenReady().then(SELF_TEST ? selfTest : main);
app.on("window-all-closed", () => { if (!startupTransition) app.quit(); });
app.on("before-quit", (event) => {
  if (updaterGuard && updaterGuard.handleBeforeQuit(event)) return;
  quitting = true;
  startEnded();
  web?.stop();
  void assistantServer?.stop();
  uiPreferences?.dispose();
  okFilow?.dispose();
});
app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  stopTunnels({ wait: true });
  if (httpsProxy) httpsProxy.close();
  if (stopSlideShowWatch) stopSlideShowWatch();
  localAi.stopOwnOllama(); // only an "ollama serve" Filow started itself; Ollama's own app keeps running
});
