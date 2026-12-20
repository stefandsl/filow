// Going back after an update that does not start (Windows installer builds).
//
// The installer leaves a copy of itself in the updater's folder, and the next one writes over it. So before
// an update is installed, that copy (the installer of the version that works) is put aside in Filow's own
// folder with its checksum. If the new version then fails to start, the user can go back to it: no download,
// so it works offline. Once the new version has started well, the copy is deleted.
//
// Never in the way: if the copy cannot be made, the update goes on without it.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const HEAD_BYTES = 8 * 1024 * 1024;
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** The product version inside a Windows program file, or "". */
function programVersion(file) {
  const fd = fs.openSync(file, "r");
  try {
    const head = Buffer.alloc(HEAD_BYTES);
    const text = head.subarray(0, fs.readSync(fd, head, 0, HEAD_BYTES, 0));
    const name = Buffer.from("ProductVersion\0", "utf16le");
    const at = text.indexOf(name);
    if (at < 0) return "";
    const found = /^\0*([^\0]{1,40})\0/.exec(text.subarray(at + name.length, at + name.length + 100).toString("utf16le"))?.[1].trim() ?? "";
    return found.replace(/^(\d+\.\d+\.\d+)\.0$/, "$1");
  } finally {
    fs.closeSync(fd);
  }
}

function checksum(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha512");
    fs.createReadStream(file).on("error", reject).on("data", (d) => hash.update(d)).on("end", () => resolve(hash.digest("hex")));
  });
}

/**
 * dir: Filow's own folder for the copy; cacheFile: the installer the updater's folder holds ("" when there
 * is none); version: the one running now; run(file, args): starts the installer, true when it is at work.
 * pauseMs, tries: how long going back waits for the installer of the update to close.
 */
function createRollback({ dir, cacheFile, version, logLine = () => {}, run = startInstaller, pauseMs = 500, tries = 120 }) {
  const copy = path.join(dir, "installer.exe"), note = path.join(dir, "update.json");
  const read = () => {
    try {
      const n = JSON.parse(fs.readFileSync(note, "utf8"));
      return n && VERSION.test(n.from) && VERSION.test(n.to) && /^[0-9a-f]{128}$/.test(n.sha512) ? { ...n, starts: Number.isInteger(n.starts) ? n.starts : 0 } : null;
    } catch { return null; }
  };
  const write = (n) => {
    fs.writeFileSync(`${note}.tmp`, JSON.stringify(n), { flush: true });
    fs.renameSync(`${note}.tmp`, note);
  };
  const clear = () => {
    try { fs.rmSync(note, { force: true }); } catch { /* the folder goes next */ }
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (err) { logLine(`update: the kept installer is still in use (${err.code || "error"})`); }
  };
  /** The version the user can go back to now, or "". */
  const previous = () => {
    const n = read();
    return n && n.to === version && fs.existsSync(copy) ? n.from : "";
  };
  /** The installer that brought this version can still be closing; Filow's installer leaves at once, without a word, while another one is open. */
  const updateClosed = async () => {
    if (!cacheFile) return true;
    const folder = path.join(path.dirname(cacheFile), "pending"); // where the updater starts it
    const open = () => {
      try { return fs.readdirSync(folder).some((f) => /\.exe$/i.test(f) && inUse(path.join(folder, f))); } catch { return false; }
    };
    for (let i = 0; i < tries; i++) {
      if (!open()) return true;
      await wait(pauseMs);
    }
    return !open();
  };
  return {
    previous,
    /** Before the update to `to` is installed. Never throws. */
    async keep(to) {
      clear();
      try {
        if (!cacheFile || !fs.existsSync(cacheFile)) return false;
        const found = programVersion(cacheFile);
        if (found !== version) { logLine(`update: no installer of ${version} to keep`); return false; }
        fs.mkdirSync(dir, { recursive: true });
        await fs.promises.copyFile(cacheFile, copy);
        write({ from: version, to, sha512: await checksum(copy), starts: 0 });
        logLine(`update: kept the installer of ${version}`);
        return true;
      } catch (err) {
        logLine(`update: the installer of ${version} was not kept (${err.code || err.name})`);
        clear();
        return false;
      }
    },
    /** At each start: the version to offer because the last start of this update did not finish, or "". */
    started() {
      const n = read();
      if (!n) { if (fs.existsSync(dir)) clear(); return ""; } // a copy that was still in use when it had to go
      if (n.to !== version) { clear(); return ""; } // went back, or the update was never installed
      try { write({ ...n, starts: n.starts + 1 }); } catch { /* a full disk: offered only from the error window */ }
      return n.starts > 0 ? previous() : "";
    },
    /**
     * This version has started well: nothing to go back to any more. The version before calls it too, as it
     * quits for the update: then the copy has only just been made, and it stays.
     */
    good() {
      if (read()?.to !== version) return;
      clear();
      logLine(`update: ${version} started well`);
    },
    /** The user closed Filow while it was starting: that start says nothing about the version. */
    closedEarly() {
      const n = read();
      if (n?.to === version && n.starts > 0) try { write({ ...n, starts: n.starts - 1 }); } catch { /* offered once too often */ }
    },
    /** Starts the kept installer; the caller then quits. False when it is not the one that was kept, or did not start. */
    async goBack() {
      const n = read();
      if (!previous()) return false;
      try {
        if (await checksum(copy) !== n.sha512) { logLine("update: the kept installer has changed, so it is not used"); return false; }
        if (!await updateClosed()) { logLine("update: the installer of the update is still open"); return false; }
        logLine(`update: going back to ${n.from}`); // now: the installer ends this Filow if it is still open
        const ok = await run(copy, ["--updated", "/S", "--force-run"]);
        if (!ok) logLine(`update: the installer of ${n.from} did not start, or ended without doing its work`);
        return ok;
      } catch (err) {
        logLine(`update: could not go back (${err.code || err.name})`);
        return false;
      }
    },
  };
}

/** Windows lets nobody write to a program that is running. */
function inUse(file) {
  try { fs.closeSync(fs.openSync(file, "r+")); return false; } catch (err) { return err.code === "EBUSY"; }
}

/**
 * Starts an installer on its own, so it goes on when Filow quits; true when it is at work. It is started once:
 * one that ends without doing its work may have asked for an administrator and got a no, and must not ask again.
 * One at work closes this Filow itself, so holdMs only has to be longer than Windows' own question (2 minutes).
 */
function startInstaller(file, args, { run = spawn, holdMs = 150_000 } = {}) {
  return new Promise((resolve) => {
    const child = run(file, args, { detached: true, stdio: "ignore" });
    const timer = setTimeout(() => { child.unref(); resolve(true); }, holdMs);
    const ended = (ok) => { clearTimeout(timer); resolve(ok); };
    child.once("error", () => ended(false));
    child.once("exit", (code) => ended(code === 0));
  });
}

/** The installer in the updater's folder, named by the packaged app-update.yml; "" in other builds. */
function cachedInstaller({ resourcesPath, localAppData, platform = process.platform }) {
  if (platform !== "win32" || !localAppData) return "";
  try {
    const name = /^updaterCacheDirName:\s*['"]?([^'"\r\n]+?)['"]?\s*$/m.exec(fs.readFileSync(path.join(resourcesPath, "app-update.yml"), "utf8"))?.[1] ?? "";
    return name && path.basename(name) === name && name !== ".." ? path.join(localAppData, name, "installer.exe") : "";
  } catch { return ""; }
}

module.exports = { createRollback, startInstaller, programVersion, cachedInstaller };
