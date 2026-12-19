const { withLocalDate } = require("./prompt-date");
// OK Filow agents (docs/OKFILOW-GAUNTLET.md row 13), HeyClicky's "agent, ..." background jobs.
// Saying or typing "agent, <task>" starts a coding-agent CLI the user already has (Codex or Claude
// Code) in a folder of its own. The job runs in the background; when it ends, OK Filow says so and
// opens what it made. Nothing runs unless the user asked for it in words.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

/**
 * "agent, make a PDF..." / "agent: ..." / "OK Filow agent ..." / "hey agent ..." -> the task, else null.
 * Without a wake word ("ok", "hey", "filow") the word must be followed by a comma or colon, so a
 * question that merely starts with "Agents in this list..." is answered, not run as a job.
 */
const WOKEN_RE = /^\s*(?:(?:hey|ok|okay)[\s,]+(?:filow[\s,]+)?|filow[\s,]+)(?:agents?|agente|agenti)\b[\s,:.-]*(.*)$/is;
const PLAIN_RE = /^\s*(?:agents?|agente|agenti)\s*[,:]\s*(.*)$/is;
// Speech-to-text writes no commas: "Agent write a note about rockets". The singular word followed by
// a request counts; a question ("agent settings, where are they?") does not.
const SPOKEN_RE = /^\s*(?:agent|agente)[\s.]+([^?]*[^?\s])\s*[.!]?\s*$/is;
function agentTask(text) {
  const t = String(text || "");
  const m = WOKEN_RE.exec(t) || PLAIN_RE.exec(t) || SPOKEN_RE.exec(t);
  if (!m) return null;
  const task = m[1].trim();
  return task.length >= 3 ? task : null;
}

/** Results OK Filow may open by itself: documents and media only, never anything that runs. */
const OPENABLE = new Set([".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".md", ".txt", ".csv", ".html", ".htm", ".docx", ".xlsx", ".pptx", ".odt", ".ods", ".odp", ".mp3", ".wav", ".mp4", ".json"]);
function safeToOpen(p) {
  return OPENABLE.has(path.extname(String(p || "")).toLowerCase());
}

/** A short title from the task: its first words, capitalised. */
function titleOf(task) {
  const words = String(task).replace(/[\r\n]+/g, " ").split(/\s+/).filter(Boolean).slice(0, 6).join(" ");
  const t = words.length > 48 ? `${words.slice(0, 47)}…` : words;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** The instructions every job gets, around the user's own words. */
function jobPrompt(task, context, date = new Date()) {
  return withLocalDate([
    "You are an OK Filow agent running in the background on the user's Windows PC.",
    "Do the task below on your own; do not ask questions unless you truly cannot continue.",
    "Work only inside the current folder. Save every file you make in ./output (create it).",
    "Do not open files or apps yourself; OK Filow opens your results when you finish.",
    "When done, reply with two or three plain sentences saying what you made, then a line",
    "ARTIFACTS: followed by the output file names separated by commas (or none).",
  ].join("\n"), date) + [
    context ? `\nWhat was on the user's screen when they asked: ${context}` : "",
    `\nTask: ${task}`,
  ].join("\n");
}

/** Which CLI to use: the setting, else Codex, else Claude Code. Returns null when neither exists. */
function pickCli(setting, has) {
  if (setting === "codex" || setting === "claude") return has(setting) ? setting : null;
  if (has("codex")) return "codex";
  if (has("claude")) return "claude";
  return null;
}

/** Splits the agent's final reply into the summary and the ARTIFACTS list. */
function parseReply(reply) {
  const text = String(reply || "").trim();
  const m = /^\s*ARTIFACTS:\s*(.*)$/im.exec(text);
  const artifacts = m && !/^none\.?$/i.test(m[1].trim())
    ? m[1].split(",").map((s) => s.trim().replace(/^["'`]|["'`]$/g, "")).filter(Boolean)
    : [];
  const summary = (m ? text.slice(0, m.index) : text).trim().split(/\n+/).slice(-4).join(" ").slice(0, 600);
  return { summary, artifacts };
}

function commandFor(cli, dir) {
  if (cli === "codex") {
    return { cmd: "codex", args: ["exec", "--skip-git-repo-check", "-s", "workspace-write", "-C", dir, "-o", path.join(dir, "reply.txt"), "-"] };
  }
  return { cmd: "claude", args: ["-p", "--permission-mode", "acceptEdits", "--output-format", "text"] };
}

const COMMON_ENV_ALLOW = new Set([
  "path", "home", "lang",
  "http_proxy", "https_proxy", "no_proxy", "all_proxy",
  "node_extra_ca_certs", "ssl_cert_file", "ssl_cert_dir", "requests_ca_bundle",
  "xdg_config_home", "xdg_data_home", "xdg_cache_home",
]);
const WIN_ENV_ALLOW = new Set([
  ...COMMON_ENV_ALLOW,
  "systemroot", "systemdrive", "windir", "comspec", "pathext",
  "temp", "tmp", "userprofile", "homedrive", "homepath", "appdata",
  "localappdata", "programdata", "programfiles", "programfiles(x86)",
  "number_of_processors", "processor_architecture", "os",
  "computername", "username", "userdomain",
]);
const POSIX_ENV_ALLOW = new Set([
  ...COMMON_ENV_ALLOW,
  "user", "logname", "shell", "tmpdir", "term",
]);
const CLI_ENV_ALLOW = {
  codex: new Set(["codex_home", "openai_base_url"]),
  claude: new Set([
    "claude_config_dir", "claude_code_git_bash_path",
    "anthropic_base_url", "claude_code_use_bedrock", "claude_code_use_vertex",
    "aws_region", "aws_profile",
  ]),
};
const ALL_CLI_ENV_ALLOW = new Set([...CLI_ENV_ALLOW.codex, ...CLI_ENV_ALLOW.claude]);
const SAFE_WIN_EXTS = new Set([".exe", ".com", ".cmd", ".bat"]);
const SAFE_CLI_NAME_RE = /^[a-z0-9._-]+$/i;

function envGet(env, name) {
  if (!env) return undefined;
  if (Object.prototype.hasOwnProperty.call(env, name) && env[name] !== undefined) return env[name];
  const want = name.toLowerCase();
  for (const [k, v] of Object.entries(env)) {
    if (k.toLowerCase() === want && v !== undefined) return v;
  }
  return undefined;
}

/**
 * Minimal allow-listed environment for the agent CLI: OS, proxy, CA, XDG, HOME, and the CLI's
 * documented provider and config variables, never Filow's secrets, API keys, tokens, or NODE_OPTIONS.
 */
function agentEnv(env = process.env, cli = "", platform = process.platform) {
  const allow = platform === "win32" ? WIN_ENV_ALLOW : POSIX_ENV_ALLOW;
  const cliAllow = cli ? (CLI_ENV_ALLOW[cli] || null) : ALL_CLI_ENV_ALLOW;
  const out = { NO_COLOR: "1" };
  for (const [k, v] of Object.entries(env || {})) {
    if (v === undefined) continue;
    const lower = k.toLowerCase();
    const allowedCli = cliAllow ? cliAllow.has(lower) : false;
    if (allow.has(lower) || /^lc_[a-z0-9_]+$/i.test(k) || allowedCli) out[k] = v;
  }
  return out;
}

function tryRealpath(p) {
  try { return fs.realpathSync(p); } catch { return null; }
}

function normPath(p, platform) {
  const resolved = (platform === "win32" ? path.win32 : path.posix).resolve(p);
  return platform === "win32" ? resolved.toLowerCase() : resolved;
}

function isAbsoluteTrustedForm(p, platform) {
  if (typeof p !== "string" || !p || /[\r\n\0]/.test(p)) return false;
  if (platform === "win32") return /^[a-z]:[\\/]/i.test(p);
  return p.startsWith("/");
}

function isInsideOrEqual(candidate, rootDir, platform) {
  const c = normPath(candidate, platform);
  const r = normPath(rootDir, platform);
  if (c === r) return true;
  const sep = platform === "win32" ? "\\" : "/";
  const prefix = r.endsWith(sep) ? r : r + sep;
  return c.startsWith(prefix);
}

function untrustedRoots(env, platform, extraUntrusted = []) {
  const raw = [];
  const add = (p) => { if (p && isAbsoluteTrustedForm(p, platform)) raw.push(p); };
  add(envGet(env, "TEMP"));
  add(envGet(env, "TMP"));
  add(os.tmpdir());
  if (platform === "win32") {
    const sysRoot = envGet(env, "SystemRoot") || envGet(env, "windir") || "C:\\Windows";
    const sysDrive = envGet(env, "SystemDrive") || "C:";
    const profile = envGet(env, "USERPROFILE") || os.homedir();
    add(path.win32.join(sysRoot, "Temp"));
    add(path.win32.join(sysRoot, "Tasks"));
    add(envGet(env, "PUBLIC") || path.win32.join(`${sysDrive}\\`, "Users", "Public"));
    if (profile) add(path.win32.join(profile, "Downloads"));
  } else {
    add(envGet(env, "TMPDIR"));
    add("/tmp");
    add("/var/tmp");
    const home = envGet(env, "HOME") || os.homedir();
    if (home) add(path.posix.join(home, "Downloads"));
  }
  for (const dir of extraUntrusted) add(dir);
  const expanded = [];
  const seen = new Set();
  for (const p of raw) {
    for (const variant of [p, tryRealpath(p)]) {
      if (!variant || !isAbsoluteTrustedForm(variant, platform)) continue;
      const key = normPath(variant, platform);
      if (!seen.has(key)) { seen.add(key); expanded.push(variant); }
    }
  }
  return expanded;
}

/**
 * True only for an existing absolute executable file outside user-writable drop folders
 * (Temp, Downloads, Public, world-writable POSIX folders) and outside the current working folder.
 */
function isTrustedProgramPath(filePath, opts = {}) {
  const env = opts.env || process.env;
  const platform = opts.platform || process.platform;
  const cwd = opts.cwd !== undefined ? opts.cwd : process.cwd();
  if (!isAbsoluteTrustedForm(filePath, platform)) return false;

  const pathMod = platform === "win32" ? path.win32 : path.posix;
  const resolved = pathMod.resolve(filePath);
  let stat;
  try { stat = fs.statSync(resolved); } catch { return false; }
  if (!stat.isFile()) return false;

  const real = tryRealpath(resolved);
  if (!real || !isAbsoluteTrustedForm(real, platform)) return false;
  if (platform === "win32") {
    if (!SAFE_WIN_EXTS.has(path.win32.extname(real).toLowerCase())) return false;
  } else {
    try { fs.accessSync(real, fs.constants.X_OK); } catch { return false; }
    for (const item of [real, path.posix.dirname(real), path.posix.dirname(resolved)]) {
      let st;
      try { st = fs.statSync(item); } catch { return false; }
      if ((st.mode & 0o002) !== 0) return false;
    }
  }

  const badRoots = untrustedRoots(env, platform, opts.extraUntrusted);
  const cwdVariants = [];
  if (cwd && isAbsoluteTrustedForm(cwd, platform)) {
    cwdVariants.push(normPath(cwd, platform));
    const realCwd = tryRealpath(cwd);
    if (realCwd && isAbsoluteTrustedForm(realCwd, platform)) cwdVariants.push(normPath(realCwd, platform));
  }

  for (const p of [resolved, real]) {
    const dir = pathMod.dirname(p);
    if (cwdVariants.includes(normPath(dir, platform))) return false;
    for (const root of badRoots) {
      if (isInsideOrEqual(dir, root, platform)) return false;
    }
  }
  return true;
}

/** Walks PATH (with PATHEXT on Windows) and returns the first trusted absolute program path. */
function resolveCli(name, opts = {}) {
  if (typeof name !== "string" || !SAFE_CLI_NAME_RE.test(name) || name === "." || name === "..") return null;
  const env = opts.env || process.env;
  const platform = opts.platform || process.platform;
  const pathMod = platform === "win32" ? path.win32 : path.posix;
  const rawPath = envGet(env, "PATH") || "";
  const delim = platform === "win32" ? ";" : ":";
  let exts = [""];
  if (platform === "win32") {
    const rawExt = envGet(env, "PATHEXT") || ".COM;.EXE;.BAT;.CMD";
    const seenExt = new Set();
    exts = [];
    for (const part of rawExt.split(";")) {
      const e = part.trim().toLowerCase();
      if (SAFE_WIN_EXTS.has(e) && !seenExt.has(e)) { seenExt.add(e); exts.push(e); }
    }
    if (!exts.length) exts = [".exe", ".com", ".cmd", ".bat"];
  }

  const seenDirs = new Set();
  for (const entry of rawPath.split(delim)) {
    let dir = entry.trim();
    if (platform === "win32" && dir.length >= 2 && dir.startsWith('"') && dir.endsWith('"')) dir = dir.slice(1, -1).trim();
    if (!isAbsoluteTrustedForm(dir, platform)) continue;
    const key = normPath(dir, platform);
    if (seenDirs.has(key)) continue;
    seenDirs.add(key);

    for (const ext of exts) {
      const candidate = pathMod.join(dir, name + ext);
      if (isTrustedProgramPath(candidate, opts)) return pathMod.resolve(candidate);
    }
  }
  return null;
}

const CMD_META_RE = /[()%!^"<>&|]/g;
const CMD_PATH_META_RE = /[()%!^"<>&| ;,=\t]/g;

function escapeCmdPath(programPath) {
  const s = String(programPath);
  if (/[\r\n\0"]/.test(s)) throw new Error("Unsafe character in Windows shim path.");
  return s.replace(CMD_PATH_META_RE, "^$&");
}

function escapeCmdArg(token) {
  const s = String(token);
  if (/[\r\n\0]/.test(s)) throw new Error("Unsafe character in Windows command argument.");
  // Quote for MSVC CommandLineToArgvW, then caret-escape twice (cmd /c and batch %*).
  let out = `"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, "$1$1")}"`;
  out = out.replace(CMD_META_RE, "^$&");
  out = out.replace(CMD_META_RE, "^$&");
  return out;
}

function resolveComSpec(env, opts) {
  const fallback = path.win32.join(envGet(env, "SystemRoot") || envGet(env, "windir") || "C:\\Windows", "System32", "cmd.exe");
  const configured = envGet(env, "ComSpec");
  if (configured && isTrustedProgramPath(configured, { ...opts, env, platform: "win32" }) && path.win32.basename(configured).toLowerCase() === "cmd.exe") {
    return path.win32.resolve(configured);
  }
  return fallback;
}

/** Builds a shell: false spawn invocation; Windows .cmd/.bat shims run via ComSpec /d /v:off /s /c. */
function spawnSpec(programPath, args, opts = {}) {
  const platform = opts.platform || process.platform;
  const env = opts.env || agentEnv(process.env);
  if (!isAbsoluteTrustedForm(programPath, platform)) throw new Error("Refused non-absolute agent program path.");
  const baseOptions = { cwd: opts.cwd, shell: false, windowsHide: true, env };
  if (platform === "win32" && /\.(cmd|bat)$/i.test(programPath)) {
    const comSpec = resolveComSpec(env, opts);
    const cmdLine = [escapeCmdPath(programPath), ...args.map(escapeCmdArg)].join(" ");
    return {
      file: comSpec,
      args: ["/d", "/v:off", "/s", "/c", `"${cmdLine}"`],
      options: { ...baseOptions, windowsVerbatimArguments: true },
    };
  }
  return { file: programPath, args: [...args], options: baseOptions };
}

/**
 * @param {{ baseDir: string, logLine: (s: string) => void, onChange: (jobs: object[]) => void,
 *           cli: () => string, which?: (name: string) => boolean, resolve?: (name: string) => string | null,
 *           openPath: (p: string) => void, showItem?: (p: string) => void, announce: (job: object) => void,
 *           env?: NodeJS.ProcessEnv, cwd?: string, spawn?: typeof spawn }} o
 */
function createAgents(o) {
  const file = path.join(o.baseDir, "jobs.json");
  let jobs = [];
  const procs = new Map();
  const resolved = new Map();
  const resolveOpts = () => ({ env: o.env || process.env, cwd: o.cwd !== undefined ? o.cwd : process.cwd(), extraUntrusted: [o.baseDir] });
  const resolve = (name) => {
    if (resolved.has(name)) return resolved.get(name);
    const opts = resolveOpts();
    const raw = o.resolve ? o.resolve(name) : resolveCli(name, opts);
    const trusted = raw && isTrustedProgramPath(raw, opts) ? path.resolve(raw) : null;
    if (trusted) resolved.set(name, trusted);
    return trusted;
  };
  const has = o.which || ((name) => Boolean(resolve(name)));
  const runSpawn = o.spawn || spawn;
  try { jobs = JSON.parse(fs.readFileSync(file, "utf8")); } catch { jobs = []; }
  // A job that was running when Filow quit did not finish.
  for (const j of jobs) if (j.status === "running") j.status = "stopped";

  const save = () => {
    try { fs.mkdirSync(o.baseDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(jobs.slice(-50), null, 2)); } catch (e) { o.logLine(`okfilow agents: save failed ${e.message}`); }
    o.onChange(list());
  };
  const list = () => jobs.slice().reverse().map((j) => ({ ...j }));

  function start(task, context = "") {
    const cli = pickCli(o.cli(), has);
    if (!cli) throw new Error("No agent CLI found. Install Codex (npm i -g @openai/codex) or Claude Code, then try again.");
    const programPath = resolve(cli);
    if (!programPath) throw new Error(`Refused or missing trusted ${cli} CLI. Install it in a standard folder, not Temp, Downloads, or the current folder.`);
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const dir = path.join(o.baseDir, id);
    fs.mkdirSync(path.join(dir, "output"), { recursive: true });
    const job = { id, title: titleOf(task), task, cli, dir, status: "running", startedAt: new Date().toISOString(), summary: "", artifacts: [] };
    jobs.push(job);
    const { args } = commandFor(cli, dir);
    const env = agentEnv(o.env || process.env, cli);
    const spec = spawnSpec(programPath, args, { cwd: dir, env });
    const log = fs.createWriteStream(path.join(dir, "agent.log"));
    let out = "";
    const child = runSpawn(spec.file, spec.args, { ...spec.options, detached: process.platform !== "win32" }); // its own group, so stop() ends its tools too
    procs.set(id, child);
    child.stdout.on("data", (d) => { log.write(d); out = (out + d.toString()).slice(-20000); });
    child.stderr.on("data", (d) => log.write(d));
    child.on("error", (e) => finish(job, "failed", `Could not start ${cli}: ${e.message}`));
    child.on("close", (code) => {
      log.end();
      if (job.status !== "running") return;
      let reply = out;
      try { reply = fs.readFileSync(path.join(dir, "reply.txt"), "utf8") || out; } catch { /* claude: stdout is the reply */ }
      const { summary, artifacts } = parseReply(reply);
      const made = artifacts.map((a) => path.resolve(dir, "output", path.basename(a))).filter((p) => fs.existsSync(p));
      if (!made.length) {
        try { for (const f of fs.readdirSync(path.join(dir, "output"))) made.push(path.join(dir, "output", f)); } catch { /* no output */ }
      }
      job.artifacts = made.slice(0, 10);
      finish(job, code === 0 ? "done" : "failed", summary || (code === 0 ? "Done." : `The agent stopped with code ${code}.`));
    });
    child.stdin.end(jobPrompt(task, context));
    o.logLine(`okfilow agents: started ${id} with ${cli}`);
    save();
    return { ...job };
  }

  function finish(job, status, summary) {
    if (job.status !== "running") return;
    job.status = status;
    job.summary = summary;
    job.finishedAt = new Date().toISOString();
    procs.delete(job.id);
    o.logLine(`okfilow agents: ${job.id} ${status}`);
    save();
    o.announce({ ...job });
    if (status === "done" && job.artifacts[0]) {
      if (safeToOpen(job.artifacts[0])) o.openPath(job.artifacts[0]);
      else o.showItem(job.artifacts[0]);
    }
  }

  function stop(id) {
    const child = procs.get(id);
    const job = jobs.find((j) => j.id === id);
    if (!job || job.status !== "running") return list();
    job.status = "stopped";
    job.summary = "Stopped.";
    procs.delete(id);
    if (child && child.pid) {
      // End the whole process tree (the CLI may run via a .cmd shim or spawn tools).
      if (process.platform === "win32") {
        const taskkill = path.win32.join(envGet(process.env, "SystemRoot") || "C:\\Windows", "System32", "taskkill.exe");
        spawn(taskkill, ["/PID", String(child.pid), "/T", "/F"], { shell: false, windowsHide: true, env: agentEnv(process.env) });
      } else {
        try { process.kill(-child.pid, "SIGTERM"); } catch { child.kill(); }
      }
    }
    save();
    return list();
  }

  function remove(id) {
    const job = jobs.find((j) => j.id === id);
    if (!job || job.status === "running") return list();
    jobs = jobs.filter((j) => j.id !== id);
    save();
    return list();
  }

  function dispose() {
    for (const id of [...procs.keys()]) stop(id);
  }

  return { start, stop, remove, list, dispose };
}

module.exports = { createAgents, agentTask, titleOf, jobPrompt, pickCli, parseReply, safeToOpen, agentEnv, isTrustedProgramPath, resolveCli, spawnSpec };
