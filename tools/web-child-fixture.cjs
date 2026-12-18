const { app, utilityProcess } = require("electron");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const dir = process.env.FILOW_USER_DATA_DIR;
app.setPath("userData", dir);
app.setPath("sessionData", dir);
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const { createWebServer } = require("../apps/desktop/web-server");
  const sockets = new Set();
  const cloud = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write("data: hi\n\n");
  });
  cloud.on("connection", s => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  await new Promise(resolve => cloud.listen(0, "127.0.0.1", resolve));
  const cloudUrl = `http://127.0.0.1:${cloud.address().port}/stream`;
  const entry = path.join(dir, "server.cjs");
  fs.writeFileSync(entry, `if (process.env.FILOW_DESKTOP_TOKEN || globalThis.__filowDesktopToken !== "ipc") process.exit(2);
globalThis.__filowSecretBox.encrypt("sample").then(async sealed => {
  if (await globalThis.__filowSecretBox.decrypt(sealed) === "sample") globalThis.__filowPerfLog("child confirmed");
});
fetch(${JSON.stringify(cloudUrl)}).then(async r => {
  const reader = r.body.getReader();
  await reader.read();
  globalThis.__filowPerfLog("stream open");
  try { while (!(await reader.read()).done) {} } catch (e) {
    if (e && e.code === "FILOW_OFFLINE") globalThis.__filowPerfLog("stream aborted");
  }
});`);
  const seen = new Set();
  const waiters = [];
  const log = line => { seen.add(line); for (const fn of waiters) fn(); };
  const waitForLog = text => new Promise(resolve => {
    const check = () => { if (seen.has(text)) resolve(); };
    waiters.push(check);
    check();
  });
  const server = createWebServer({
    fork: env => utilityProcess.fork(path.resolve("apps/desktop/web-server-child.js"), [], { env, stdio: "pipe" }),
    env: process.env, entry, token: "ipc", log,
    box: { available: () => true, encrypt: () => "sealed", decrypt: () => "sample" },
    fatal: () => app.exit(1),
  });
  await server.start();
  await waitForLog("child confirmed");
  await waitForLog("stream open");
  await server.change({ FILOW_OFFLINE: "1" });
  await waitForLog("stream aborted");
  server.stop();
  for (const s of sockets) s.destroy();
  cloud.close();
  console.log("child confirmed");
  app.quit();
}).catch(() => app.exit(1));
