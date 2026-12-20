// The first file Electron runs: it loads the app (main.js). It does one thing more: when the app cannot even be
// loaded (a file missing from the package, say), nothing in main.js can say so or offer the version before the
// update. This does, so it needs nothing but Node, Electron and update-rollback.js.
const path = require("node:path");

function cannotLoad(err) {
  const { app, dialog } = require("electron");
  const fs = require("node:fs");
  const reason = String(err && err.stack ? err.stack : err);
  console.error(reason);
  let unattended = process.argv.some((a) => a.startsWith("--self-test"));
  try { unattended ||= Boolean(process.env.FILOW_QA_HEADLESS) && require("./qa.js").isQaBuild(app); } catch { /* that file may be the missing one */ }
  if (unattended) return app.exit(1); // nobody is there to answer a box
  // main.js may have stopped before it chose the profile of a test run.
  const profile = process.env.FILOW_USER_DATA_DIR;
  if (profile && path.isAbsolute(profile)) app.setPath("userData", profile);
  const userData = app.getPath("userData");
  const logLine = (line) => { try { fs.appendFileSync(path.join(userData, "startup.log"), `${new Date().toISOString()} ${line}\n`); } catch { /* the box still says it */ } };
  logLine(`startup failed before the app was loaded: ${reason}`);
  let rollback = null;
  try {
    const { createRollback, cachedInstaller } = require("./update-rollback");
    rollback = createRollback({ dir: path.join(userData, "previous-version"), cacheFile: cachedInstaller({ resourcesPath: process.resourcesPath, localAppData: process.env.LOCALAPPDATA }), version: app.getVersion(), logLine });
  } catch { /* that file may be the missing one */ }
  const text = (key, vars, english) => {
    try {
      const { t, langFromLocale } = require("./vendor/i18n");
      return t(key, langFromLocale(app.getLocale()), vars);
    } catch { return english; }
  };
  void app.whenReady().then(async () => {
    const previous = rollback?.previous() ?? "";
    const buttons = [text("common.close", {}, "Close"), ...(previous ? [text("menu.goBack", { version: previous }, `Go back to ${previous}`)] : [])];
    const choice = dialog.showMessageBoxSync({ type: "error", title: "Filow", message: "Filow failed to start", detail: reason.slice(0, 2000) + (previous ? `\n\n${text("menu.goBackNote", {}, "Going back takes about a minute. Filow closes and opens again by itself. If Windows asks for permission, choose Yes.")}` : ""), buttons, defaultId: 0, cancelId: 0, noLink: true });
    if (choice === 1 && !await rollback.goBack()) dialog.showErrorBox("Filow", text("menu.goBackFailed", { version: previous }, `Filow could not go back to ${previous}. Download and install that version again: your settings stay.`));
    app.exit(0);
  });
}

try {
  require("./main.js");
} catch (err) {
  cannotLoad(err);
}
