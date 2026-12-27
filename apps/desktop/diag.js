// "Report a problem" text (PRODUCTION-PLAN P2.1). The user saves the report to a file and may send it to
// anyone, so everything that could identify the user or reach their running session is masked first.

/**
 * Masks what must not leave in a report: live public-link URLs (anyone holding one can open the
 * running session), LAN and other private IPv4 addresses, the user's home folder and user name in
 * paths, e-mail addresses, and anything shaped like an API key or bearer token.
 */
function redact(text, { home = "", user = "" } = {}) {
  let s = String(text || "");
  s = s.replace(/https?:\/\/[a-z0-9-]+\.trycloudflare\.com\S*/gi, "<public link>");
  // any NAME_KEY=value, NAME_TOKEN=value or NAME_SECRET=value line (FREELLMAPI_API_KEY and whatever comes next)
  // (an "=" or ":" is required: "PRIMARY KEY constraint" and "API_KEY missing" are ordinary log lines)
  s = s.replace(/\b([A-Z0-9_]*(?:KEY|TOKEN|SECRET))(\s*[=:]\s*)[^\s"']{8,}/g, "$1$2<secret>");
  s = s.replace(/\b(sk-(?:or-v1-|proj-|ant-)?[A-Za-z0-9_-]{16,}|freellmapi-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|xox[abpr]-[A-Za-z0-9-]{10,})\b/g, "<key>");
  s = s.replace(/\b(Bearer|token|password|ACCESS_PASSWORD)([=: ]+)[^\s"']{8,}/gi, "$1$2<secret>");
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "<email>");
  s = s.replace(/\b(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/g, "<lan ip>");
  const SEP = "[\\\\/]"; // a regex class matching \ or /: logs mix C:\Users\x and C:/Users/x
  if (home) {
    const parts = home.split(/[\\/]+/).filter(Boolean).map(escapeRe);
    if (parts.length) s = s.replace(new RegExp(parts.join(SEP), "gi"), "~");
  }
  if (user && user.length >= 3) {
    s = s.replace(new RegExp(`(${SEP})${escapeRe(user)}(?=${SEP})`, "gi"), "$1<user>");
  }
  return s;
}

/** The kinds of startup.log line a report may hold: how Filow's own line starts. */
const KINDS = ["about", "asked the Ollama app", "assistant", "cloudflared", "CRASH", "daily", "dictation", "firewall rule", "freellm", "ink", "LOAD", "local AI", "main window shown",
  "migration", "models", "offline", "okfilow", "okfilow agents", "okfilow failed to start", "okfilow overlay", "okfilow panel", "okfilow tray",
  "Ollama", "PowerPoint registration", "public link", "report", "s1", "second launch", "secrets", "self-test", "setup download stopped",
  "splash failed", "splash shown", "started", "startup", "startup failed", "startup watchdog", "stt", "take", "the Ollama app", "truecase", "tts", "tunnel",
  "update", "web server", "welcome"];
/** Kinds that stay out: what a computer-use step did, folders of the user, and the test switches. */
const LEFT_OUT = ["action-driver", "computer-use", "error dialog", "migrated profile", "okfilow qa", "qa headless"];
const startsWith = (kinds) => new RegExp(`^(?:${kinds.join("|")})(?![\\w-])`);
const KNOWN = startsWith(KINDS), UNWANTED = startsWith(LEFT_OUT);
/** Whether a report may hold this line of the log (without its time). */
const reportable = (line) => KNOWN.test(line) && !UNWANTED.test(line);

const CUT = "<cut>";
/** One endless line must not push every other line out of the report. */
const LINE_MAX = 600;
/**
 * Where somebody's own words or names can start in a line: a quote (an apostrophe inside a word is none)
 * or a folder path (C:\..., \\server\..., /home/..., ~/..., file:/...).
 */
const PERSONAL = /["“”„«»‹›「『‘‚＂`]|(?<![\p{L}\p{N}])'|(?<![A-Za-z])[A-Za-z]:[\\/]|\\\\|~[\\/]|file:\/|(?<![\p{L}\p{N}/)])\/(?=[^\s/])/u;
/**
 * Each line up to the first quote or path. The rest goes whole: quotes inside quotes, a quote that was cut
 * off and a folder name with spaces have no end that can be trusted.
 */
function cutPersonal(text) {
  return text.split("\n").map((line) => { const at = line.search(PERSONAL); return at < 0 ? line : line.slice(0, at) + CUT; }).join("\n");
}

/** The end of a text from a whole line on: half a line can have lost the quote that says where to cut. */
function lastWholeLines(text, max) {
  if (text.length <= max) return text;
  const at = text.indexOf("\n", text.length - max - 1);
  return at < 0 ? "" : text.slice(at + 1);
}

/** A stack line: where in Filow's own code, without the folder it is installed in. Anything else is cut like a line. */
function stackLine(line) {
  const own = /^(\s+at )([\w$.<>[\] ]{1,120} \()?.*?((?:app\.asar(?:\.unpacked)?|node_modules|resources[\\/](?:app|server))[\\/][\w@$.\\/()[\]-]{1,300}:\d+:\d+)\)?$/.exec(line);
  if (own) return own[1] + (own[2] || "(") + own[3] + ")";
  return /^\s+at [\w$.<>[\] ]{1,120} \((?:node:[\w/]+:\d+:\d+|native|<anonymous>)\)$/.test(line) ? line : "    at " + CUT;
}

/**
 * The end of startup.log for a report: the lines whose kind is known, without quoted text and paths, and
 * the stack of a crash. Every other line (what another program printed, a kind added later) is counted, not
 * copied: redact() can only mask what it recognises, and the report may become a public issue.
 */
function reportLines(text, max, mask = (line) => line) {
  const kept = [];
  let other = 0, stack = false;
  for (const line of String(text || "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    const own = /^(\d{4}-\d\d-\d\dT[\d:.]+Z )(.*)$/.exec(line);
    stack = own ? reportable(own[2]) : stack && /^\s+at \S/.test(line);
    if (!stack) other += 1;
    else kept.push(mask(own ? own[1] + cutPersonal(own[2]) : stackLine(line)).slice(0, LINE_MAX)); // masked first: half a key is not recognised
  }
  let from = kept.length, size = 0;
  while (from > 0 && size + kept[from - 1].length + 1 <= max) size += kept[--from].length + 1;
  const end = kept.slice(from);
  if (other) end.push(`(${other} other lines are not in this report)`);
  return end.join("\n");
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const fs = require("node:fs");
const { renameRetrying } = require("./rename-retry");
const path = require("node:path");
const retentionMs = 7 * 24 * 60 * 60 * 1000;

/** Only touch Filow's technical log and Crashpad dumps. Skip symbolic links and preserve Crashpad settings. */
function sweepDiagnostics(profile, { clear = false } = {}) {
  const cutoff = Date.now() - retentionMs;
  const errors = [];
  function attempt(action) {
    try { action(); } catch (err) { if (err.code !== "ENOENT") errors.push(err); }
  }
  const log = path.join(profile, "startup.log");
  attempt(() => {
    const stat = fs.lstatSync(log);
    if (!stat.isFile()) return;
    if (clear || stat.mtimeMs < cutoff) return fs.unlinkSync(log);
    // A new launch appends to the same file. Continuation lines belong to their preceding timestamp.
    const original = fs.readFileSync(log, "utf8");
    let keep = true;
    const retained = original.split(/(?<=\n)/).filter((line) => {
      const stamp = line.match(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z) /);
      if (stamp) keep = Date.parse(stamp[1]) >= cutoff;
      return keep;
    }).join("");
    if (retained !== original) {
      if (!retained) return fs.unlinkSync(log);
      const temp = fs.mkdtempSync(path.join(profile, ".log-prune-"));
      try {
        const replacement = path.join(temp, "startup.log");
        fs.writeFileSync(replacement, retained, { mode: stat.mode });
        renameRetrying(replacement, log);
      } finally {
        fs.rmSync(temp, { recursive: true, force: true });
      }
    }
  });
  for (const name of ["web-server.log", "web-server.log.old"]) {
    const file = path.join(profile, name);
    attempt(() => {
      const stat = fs.lstatSync(file);
      if (stat.isFile() && (clear || stat.mtimeMs < cutoff)) fs.unlinkSync(file);
    });
  }
  const crashDir = path.join(profile, "Crashpad");
  function visit(dir) {
    if (!fs.lstatSync(dir).isDirectory()) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      attempt(() => {
        if (entry.isDirectory()) visit(file);
        else if (entry.isFile() && ((dir === crashDir && entry.name === "metadata") || /\.dmp$/i.test(entry.name)) && (clear || fs.lstatSync(file).mtimeMs < cutoff)) fs.unlinkSync(file);
      });
    }
  }
  attempt(() => visit(crashDir));
  if (errors.length) throw new AggregateError(errors, "Diagnostic cleanup incomplete");
}

module.exports = { redact, cutPersonal, lastWholeLines, reportLines, reportable, LEFT_OUT, sweepDiagnostics };
