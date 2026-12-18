const { parentPort } = process;
const { applyChanges } = require("./web-server");
const { installOfflineGuard } = require("./offline-guard");
const pending = new Map();
let number = 0;
let offlineGuard = null;
function secret(op, value) {
  const id = ++number;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error("Key store timed out"));
    }, 2000);
    pending.set(id, { timer, resolve, reject });
    parentPort.postMessage({ type: "secret", id, op, value });
  });
}
parentPort.on("message", ({ data: m }) => {
  if (m.type === "secretReply") {
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    clearTimeout(p.timer);
    if (m.failed) p.reject(new Error("Key store unavailable"));
    else p.resolve(m.value);
    return;
  }
  if (m.type === "start") {
    globalThis.__filowDesktopToken = m.token;
    globalThis.__filowPerfLog = line => parentPort.postMessage({ type: "perf", line });
    globalThis.__filowSecretBox = {
      available: () => secret("available"),
      encrypt: value => secret("encrypt", value),
      decrypt: value => secret("decrypt", value),
    };
    globalThis.__filowGenerationPlan = (provider, model) => parentPort.postMessage({ type: "plan", provider, model });
    if (m.blockModel) require("./qa").blockTestModelPort();
    if (m.qa && m.qaSocketLog) {
      const file = m.qaSocketLog;
      require("./qa").installSocketLog(line => require("node:fs").appendFileSync(file, line));
    }
    offlineGuard = installOfflineGuard();
    require(m.entry);
    const probe = m.qa && /^([^:]+):(\d+)$/.exec(m.qaProbeOutbound || "");
    if (probe) require("node:net").connect(Number(probe[2]), probe[1])
      .on("connect", function () { this.destroy(); }).on("error", () => {});
  } else if (m.type === "env") {
    applyChanges(process.env, m.changes);
    if (process.env.FILOW_OFFLINE === "1") offlineGuard?.enforceOffline();
  } else return;
  parentPort.postMessage({ type: "ack", id: m.id });
});
