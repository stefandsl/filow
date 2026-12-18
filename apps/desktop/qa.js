// Test switches (fake microphone, QA overlays, screenshots) work only in development or in a build
// packaged as a QA build: `electron-builder ... -c.extraMetadata.filowQa=true` writes the marker into
// the app's own package.json inside app.asar. A released build never has it, and no file a user or
// another program can drop next to Filow.exe can turn it on (STANDARDS SEC-13).

function isQaBuild(app = require("electron").app, pkg = () => require("./package.json")) {
  if (!app || !app.isPackaged) return true;
  try {
    return pkg().filowQa === true;
  } catch {
    return false;
  }
}

const { describeConnect } = require("./connect-target");

/**
 * QA builds only (FILOW_QA_SOCKET_LOG=<file>): one JSON line for every TCP connection this process
 * opens, at the moment it opens it. Both the main process and the web child install this hook
 * to cover the server side of a take, including connections far shorter than a
 * netstat sample (the take probe, tools/autoloop/e2e/take.mjs, reads it for PR-01). It wraps
 * net.Socket#connect, which net.connect, tls.connect, http(s) agents and fetch (undici) all go through.
 * Not covered here: worker threads (their own net module; none of ours opens a socket today), Electron's
 * net module (Chromium's network stack: the probe's --log-net-log covers it) and DNS lookups.
 * @param {(line: string) => void} write
 * @returns {() => void} uninstall
 */
function installSocketLog(write, { net = require("node:net"), now = () => Date.now() } = {}) {
  const original = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function connect(...args) {
    try {
      const where = describeConnect(args);
      if (where) write(JSON.stringify({ at: now(), ...where }) + "\n");
    } catch {
      /* a log that cannot be written never breaks a connection */
    }
    return original.apply(this, args);
  };
  return () => {
    net.Socket.prototype.connect = original;
  };
}

/**
 * QA builds only (FILOW_QA_HARDWARE=ramGb=16,cores=8,gpu=none; main.js deletes the variable in a
 * released build): the laptop a speed baseline pretends to be (packages/core/src/hardware.ts
 * parseQaHardware). Null otherwise, or when the value is not one the parser accepts.
 */
function qaHardware(env = process.env, parse = () => require("./vendor/hardware").parseQaHardware) {
  const v = env && env.FILOW_QA_HARDWARE;
  if (!v) return null;
  try {
    return parse()(v) || null;
  } catch {
    return null;
  }
}

// Test profiles must also fence unexpected requests from the embedded web server.
function blockTestModelPort(onAttempt = () => {}, Socket = require("node:net").Socket) {
  const connect = Socket.prototype.connect;
  Socket.prototype.connect = function (...args) {
    if (describeConnect(args)?.port === 11434) {
      const error = Error("Test attempted a connection to port 11434");
      onAttempt(error);
      throw error;
    }
    return connect.apply(this, args);
  };
  return () => { Socket.prototype.connect = connect; };
}

module.exports = { blockTestModelPort, isQaBuild, describeConnect, installSocketLog, qaHardware };
