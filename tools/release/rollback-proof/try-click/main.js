// Only checks click.ps1 on the runner: the two kinds of box Filow shows.
const { app, BrowserWindow, dialog } = require("electron");
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 600, height: 400 });
  const a = await dialog.showMessageBox(w, { type: "info", title: "Try", message: "Box one is ready.", detail: "x", buttons: ["Restart now", "Later"] });
  const b = dialog.showMessageBoxSync({ type: "error", title: "Try", message: "Box two failed", detail: "x", buttons: ["Close", "Report", "Go back to 1.0.0"], noLink: true });
  app.exit(a.response === 0 && b === 2 ? 0 : 7);
});
