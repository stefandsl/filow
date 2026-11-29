// A Home shortcut may arrive before React mounts or before the session relay connects.
const { EventEmitter } = require("node:events");

function createPrompterActions(win, origin, takeLive, notifyTimeout) {
  const wc = win.webContents;
  const changes = new EventEmitter();
  const root = origin + "/";
  const path = () => win.isDestroyed() ? "" : wc.getURL().split(/[?#]/)[0];
  let frame, sessionReady = false, loading;
  const clear = () => {
    frame = undefined;
    sessionReady = false;
    changes.emit("change");
  };
  wc.on("did-start-navigation", (_event, _url, sameDocument, mainFrame) => {
    if (mainFrame && !sameDocument) clear();
  });
  wc.on("did-navigate-in-page", (_event, _url, mainFrame) => {
    if (mainFrame && path() !== root) clear();
  });
  wc.on("render-process-gone", clear);
  wc.on("destroyed", clear);

  function ready(senderFrame, state) {
    if (path() !== root || !senderFrame || senderFrame !== wc.mainFrame) return;
    frame = senderFrame;
    sessionReady = state === "session";
    changes.emit("change");
  }

  async function send(channel, args = [], beforeSend) {
    try {
      if (path() === origin + "/home" && !takeLive()) {
        if (!loading) {
          const navigation = win.loadURL(root);
          let timer;
          const timeout = new Promise(resolve => {
            timer = setTimeout(() => { notifyTimeout?.(); resolve(false); }, 10000);
          });
          loading = Promise.race([navigation.then(() => true), timeout])
            .finally(() => { clearTimeout(timer); loading = undefined; });
        }
      }
      if (loading && !await loading) return false;
      if (path() !== root) return false;
      const needsSession = channel === "session:needCode" || channel === "okfilow:phoneAskOff";
      const canSend = () => path() === root && frame && frame === wc.mainFrame && (!needsSession || sessionReady);
      if (!canSend()) {
        await new Promise(resolve => {
          const done = () => {
            clearTimeout(timer);
            changes.off("change", check);
            resolve();
          };
          const check = () => { if (canSend() || path() !== root) done(); };
          const timer = setTimeout(() => { done(); notifyTimeout?.(); }, 10000);
          changes.on("change", check);
        });
      }
      if (!canSend()) return false;
      beforeSend?.();
      wc.send(channel, ...args);
      return true;
    } catch {
      // The user closed the window or superseded its navigation.
      return false;
    }
  }
  return { ready, send };
}
module.exports = { createPrompterActions };
