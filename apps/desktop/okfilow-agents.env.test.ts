import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tmpRoot } from "./test-tmp";

const require = createRequire(import.meta.url);
const agentsMod = require("./okfilow-agents.js");
const { createAgents } = agentsMod;

// The CLI (claude) is an external program: a realistic fake on PATH records the environment it got.
const SECRETS = {
  OPENROUTER_API_KEY: "sk-or-test-secret-1",
  ANTHROPIC_API_KEY: "sk-ant-test-secret-2",
  OPENAI_API_KEY: "sk-openai-test-secret-3",
  ACCESS_PASSWORD: "lan-password-secret-4",
  FILOW_APP_PAIR_KEY: "pair-key-secret-5",
  FOO_CREDENTIALS: "cred-secret-6",
  DATABASE_URL: "postgres://user:pass@localhost:5432/prod",
  SERVICE_AUTH: "bearer-secret-7",
  UNRELATED_APP_FLAG: "do-not-leak-8",
};
const saved: Record<string, string | undefined> = {};
const cleanupDirs: string[] = [];

function trackEnv(keys: string[]) {
  for (const k of keys) {
    if (!(k in saved)) saved[k] = process.env[k];
  }
}

function makeFakeChild() {
  const child = new EventEmitter() as EventEmitter & {
    pid: number;
    stdin: PassThrough;
    stdout: PassThrough;
    stderr: PassThrough;
    kill: ReturnType<typeof vi.fn>;
  };
  child.pid = 42424;
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = vi.fn();
  return child;
}

function writeFakeNodeCli(binDir: string, name: string, scriptBody: string) {
  fs.mkdirSync(binDir, { recursive: true });
  const fake = path.join(binDir, name);
  fs.writeFileSync(fake, `#!${process.execPath}\n${scriptBody}\n`);
  fs.chmodSync(fake, 0o755);
  if (process.platform === "win32") {
    fs.writeFileSync(`${fake}.cmd`, `@echo off\r\n"${process.execPath}" "%~dp0${name}" %*\r\n`);
  }
  return process.platform === "win32" ? `${fake}.cmd` : fake;
}

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
    delete saved[k];
  }
  while (cleanupDirs.length) {
    const dir = cleanupDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("OK Filow agent child environment and trusted program resolution", () => {
  it("passes only allow-listed env vars to the real child and drops FOO_CREDENTIALS, DATABASE_URL, and other secrets", async () => {
    const root = tmpRoot("c29");
    cleanupDirs.push(root);
    const bin = path.join(root, "bin");
    writeFakeNodeCli(
      bin,
      "claude",
      'const fs=require("fs");process.stdin.resume();process.stdin.on("end",()=>{fs.writeFileSync("output/env.json",JSON.stringify(process.env));process.stdout.write("Made it.\\nARTIFACTS: env.json\\n");});',
    );

    const extraKeys = ["PATH", "LANG", "LC_ALL", "CODEX_HOME", "CLAUDE_CONFIG_DIR"];
    trackEnv([...Object.keys(SECRETS), ...extraKeys]);
    Object.assign(process.env, SECRETS, {
      LANG: "en_US.UTF-8",
      LC_ALL: "en_US.UTF-8",
      CODEX_HOME: path.join(root, "codex-home"),
      CLAUDE_CONFIG_DIR: path.join(root, "claude-config"),
    });
    process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`;

    let done!: (job: { status: string; dir: string }) => void;
    const finished = new Promise<{ status: string; dir: string }>((r) => { done = r; });
    const agents = createAgents({
      baseDir: path.join(root, "agents"), logLine: () => {}, onChange: () => {},
      cli: () => "claude", which: (n: string) => n === "claude",
      openPath: () => {}, showItem: () => {}, announce: (job: { status: string; dir: string }) => done(job),
    });
    agents.start("write a note about rockets");
    const job = await finished;
    expect(job.status).toBe("done");

    const childEnv = JSON.parse(fs.readFileSync(path.join(job.dir, "output", "env.json"), "utf8")) as Record<string, string>;
    const lowerKeys = new Set(Object.keys(childEnv).map((k) => k.toLowerCase()));
    const leaked = [...Object.keys(SECRETS), "CODEX_HOME"].filter((k) => lowerKeys.has(k.toLowerCase()));
    expect(leaked).toEqual([]);
    expect(lowerKeys.has("path")).toBe(true);
    expect(childEnv.LANG).toBe("en_US.UTF-8");
    expect(childEnv.LC_ALL).toBe("en_US.UTF-8");
    expect(childEnv.CLAUDE_CONFIG_DIR).toBe(path.join(root, "claude-config"));
    expect(childEnv.NO_COLOR).toBe("1");
  }, 20000);

  it("agentEnv allows only the Windows allow-list plus the selected CLI sign-in home", () => {
    const sample: Record<string, string> = {
      Path: "C:\\Windows\\System32;C:\\Tools",
      SystemRoot: "C:\\Windows",
      SystemDrive: "C:",
      windir: "C:\\Windows",
      ComSpec: "C:\\Windows\\System32\\cmd.exe",
      PATHEXT: ".COM;.EXE;.BAT;.CMD",
      TEMP: "C:\\Temp",
      TMP: "C:\\Temp",
      USERPROFILE: "C:\\Users\\demo",
      HOMEDRIVE: "C:",
      HOMEPATH: "\\Users\\demo",
      APPDATA: "C:\\Users\\demo\\AppData\\Roaming",
      LOCALAPPDATA: "C:\\Users\\demo\\AppData\\Local",
      ProgramData: "C:\\ProgramData",
      ProgramFiles: "C:\\Program Files",
      "ProgramFiles(x86)": "C:\\Program Files (x86)",
      NUMBER_OF_PROCESSORS: "8",
      PROCESSOR_ARCHITECTURE: "AMD64",
      OS: "Windows_NT",
      COMPUTERNAME: "DEMO-PC",
      USERNAME: "demo",
      USERDOMAIN: "DEMO-PC",
      LANG: "en_US.UTF-8",
      LC_MESSAGES: "en_US.UTF-8",
      CODEX_HOME: "C:\\Users\\demo\\.codex",
      CLAUDE_CONFIG_DIR: "C:\\Users\\demo\\.claude",
      FOO_CREDENTIALS: "secret-a",
      DATABASE_URL: "postgres://secret",
      SERVICE_AUTH: "secret-b",
      OPENROUTER_API_KEY: "secret-c",
      RANDOM_VAR: "nope",
    };

    const forCodex = agentsMod.agentEnv(sample, "codex", "win32") as Record<string, string>;
    expect(forCodex.Path).toBe(sample.Path);
    expect(forCodex.SystemRoot).toBe(sample.SystemRoot);
    // R27: Windows child processes keep SystemDrive and COMPUTERNAME (and the user identity).
    expect(forCodex.SystemDrive).toBe(sample.SystemDrive);
    expect(forCodex.COMPUTERNAME).toBe(sample.COMPUTERNAME);
    expect(forCodex.USERNAME).toBe(sample.USERNAME);
    expect(forCodex.USERDOMAIN).toBe(sample.USERDOMAIN);
    expect(forCodex.CODEX_HOME).toBe(sample.CODEX_HOME);
    expect(forCodex.LC_MESSAGES).toBe(sample.LC_MESSAGES);
    expect(forCodex.NO_COLOR).toBe("1");
    expect(forCodex.CLAUDE_CONFIG_DIR).toBeUndefined();
    expect(forCodex.FOO_CREDENTIALS).toBeUndefined();
    expect(forCodex.DATABASE_URL).toBeUndefined();
    expect(forCodex.SERVICE_AUTH).toBeUndefined();
    expect(forCodex.OPENROUTER_API_KEY).toBeUndefined();
    expect(forCodex.RANDOM_VAR).toBeUndefined();

    const forClaude = agentsMod.agentEnv(sample, "claude", "win32") as Record<string, string>;
    expect(forClaude.CLAUDE_CONFIG_DIR).toBe(sample.CLAUDE_CONFIG_DIR);
    expect(forClaude.CODEX_HOME).toBeUndefined();
    expect(forClaude.FOO_CREDENTIALS).toBeUndefined();
    expect(forClaude.DATABASE_URL).toBeUndefined();
  });

  it("refuses programs found in Temp, Downloads, or the current working folder", () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "x24-s3-temp-"));
    cleanupDirs.push(tempDir);
    const tempBin = path.join(tempDir, "bin");
    const tempProg = writeFakeNodeCli(tempBin, "claude", "process.exit(0);");

    const trustedRoot = tmpRoot("x24-s3-trusted");
    cleanupDirs.push(trustedRoot);
    const trustedBin = path.join(trustedRoot, "bin");
    const trustedProg = writeFakeNodeCli(trustedBin, "claude", "process.exit(0);");

    // 1. Only in Temp -> resolveCli returns null and createAgents.start refuses without spawning.
    const tempOnlyEnv = { ...process.env, PATH: tempBin };
    expect(agentsMod.isTrustedProgramPath(tempProg, { env: tempOnlyEnv })).toBe(false);
    expect(agentsMod.resolveCli("claude", { env: tempOnlyEnv })).toBeNull();

    const spawnSpy = vi.fn();
    const agents = createAgents({
      baseDir: path.join(trustedRoot, "jobs"),
      logLine: () => {},
      onChange: () => {},
      cli: () => "claude",
      which: () => true,
      env: tempOnlyEnv,
      spawn: spawnSpy,
      openPath: () => {},
      announce: () => {},
    });
    expect(() => agents.start("write a note")).toThrow(/refused|missing|trusted|not found/i);
    expect(spawnSpy).not.toHaveBeenCalled();

    // 2. Temp earlier on PATH than trusted folder -> skips Temp and resolves trusted path.
    const mixedEnv = { ...process.env, PATH: `${tempBin}${path.delimiter}${trustedBin}` };
    expect(agentsMod.resolveCli("claude", { env: mixedEnv })).toBe(path.resolve(trustedProg));

    // 3. Downloads folder -> refused.
    const fakeProfile = path.join(trustedRoot, "profile");
    const downloadsSub = path.join(fakeProfile, "Downloads", "archive");
    const dlProg = writeFakeNodeCli(downloadsSub, "codex", "process.exit(0);");
    const dlEnv = { ...process.env, USERPROFILE: fakeProfile, HOME: fakeProfile, PATH: downloadsSub };
    expect(agentsMod.isTrustedProgramPath(dlProg, { env: dlEnv })).toBe(false);
    expect(agentsMod.resolveCli("codex", { env: dlEnv })).toBeNull();

    // 4. Current working folder (and relative "." on PATH) -> refused.
    const fakeCwd = path.join(trustedRoot, "workspace");
    const cwdProg = writeFakeNodeCli(fakeCwd, "codex", "process.exit(0);");
    expect(agentsMod.isTrustedProgramPath(cwdProg, { env: process.env, cwd: fakeCwd })).toBe(false);
    expect(agentsMod.resolveCli("codex", { env: { ...process.env, PATH: fakeCwd }, cwd: fakeCwd })).toBeNull();
    expect(agentsMod.resolveCli("codex", { env: { ...process.env, PATH: "." }, cwd: fakeCwd })).toBeNull();

    // 5. Relative and UNC paths -> refused; okfilow.js wires resolveCli instead of spawning where/which.
    expect(agentsMod.isTrustedProgramPath("codex.exe", { env: process.env })).toBe(false);
    expect(agentsMod.isTrustedProgramPath("\\\\server\\share\\codex.exe", { env: process.env, platform: "win32" })).toBe(false);
    const okfSrc = fs.readFileSync(new URL("./okfilow.js", import.meta.url), "utf8");
    expect(okfSrc).toContain("resolveCli");
    expect(okfSrc).not.toMatch(/spawnSync\([^)]*["']where["']/);
  });

  it("spawns with shell: false and an absolute path, and runs .cmd shims through ComSpec /d /v:off /s /c", async () => {
    const root = tmpRoot("x24-s3-spawn");
    cleanupDirs.push(root);

    // Direct binary (.exe on Windows, executable file on POSIX)
    const exeBin = path.join(root, "exe-bin");
    fs.mkdirSync(exeBin, { recursive: true });
    const exeName = process.platform === "win32" ? "codex.exe" : "codex";
    const exePath = path.join(exeBin, exeName);
    fs.writeFileSync(exePath, "stub");
    fs.chmodSync(exePath, 0o755);

    const envWithSecrets = {
      ...process.env,
      PATH: exeBin,
      PATHEXT: ".EXE;.CMD",
      FOO_CREDENTIALS: "must-not-pass",
      DATABASE_URL: "postgres://must-not-pass",
      CODEX_HOME: path.join(root, "codex-home"),
    };
    const exeChild = makeFakeChild();
    const spawnSpy = vi.fn(() => exeChild);
    const agentsExe = createAgents({
      baseDir: path.join(root, "jobs-exe"),
      logLine: () => {},
      onChange: () => {},
      cli: () => "codex",
      env: envWithSecrets,
      spawn: spawnSpy,
      openPath: () => {},
      announce: () => {},
    });
    agentsExe.start("audit & echo PWNED");
    exeChild.emit("close", 0);
    await new Promise((r) => setTimeout(r, 20));

    expect(spawnSpy).toHaveBeenCalledTimes(1);
    const [exeFile, exeArgs, exeOpts] = spawnSpy.mock.calls[0] as [string, string[], Record<string, unknown>];
    expect(path.isAbsolute(exeFile)).toBe(true);
    expect(exeFile).toBe(path.resolve(exePath));
    expect(exeOpts.shell).toBe(false);
    expect(exeArgs.join(" ")).not.toContain("PWNED");
    const passedEnv = exeOpts.env as Record<string, string>;
    expect(passedEnv.FOO_CREDENTIALS).toBeUndefined();
    expect(passedEnv.DATABASE_URL).toBeUndefined();
    expect(Object.keys(passedEnv).some((k) => k.toLowerCase() === "path")).toBe(true);

    if (process.platform === "win32") {
      // .cmd shim in a folder with spaces and "&"
      const cmdBin = path.join(root, "bin & tools");
      writeFakeNodeCli(cmdBin, "codex", "process.exit(0);");
      const cmdEnv = {
        ...envWithSecrets,
        PATH: cmdBin,
        PATHEXT: ".CMD;.EXE",
      };
      const cmdChild = makeFakeChild();
      const cmdSpawnSpy = vi.fn(() => cmdChild);
      const agentsCmd = createAgents({
        baseDir: path.join(root, "jobs & out"),
        logLine: () => {},
        onChange: () => {},
        cli: () => "codex",
        env: cmdEnv,
        spawn: cmdSpawnSpy,
        openPath: () => {},
        announce: () => {},
      });
      agentsCmd.start("audit & echo PWNED");
      cmdChild.emit("close", 0);
      await new Promise((r) => setTimeout(r, 20));

      expect(cmdSpawnSpy).toHaveBeenCalledTimes(1);
      const [cmdFile, cmdArgs, cmdOpts] = cmdSpawnSpy.mock.calls[0] as [string, string[], Record<string, unknown>];
      expect(path.isAbsolute(cmdFile)).toBe(true);
      expect(cmdFile.toLowerCase().endsWith("cmd.exe")).toBe(true);
      expect(cmdOpts.shell).toBe(false);
      expect(cmdOpts.windowsVerbatimArguments).toBe(true);
      expect(cmdArgs.slice(0, 4)).toEqual(["/d", "/v:off", "/s", "/c"]);
      expect(cmdArgs[4]).toContain("codex.cmd");
      expect(cmdArgs[4]).not.toContain("PWNED");
    }
  });

  it("agentEnv passes proxy (any case), CA, XDG, HOME, and CLI provider/base-URL vars while blocking keys, tokens, and NODE_OPTIONS", () => {
    const sample: Record<string, string> = {
      PATH: "C:\\Windows\\System32",
      SystemRoot: "C:\\Windows",
      HTTP_PROXY: "http://proxy.corp:8080",
      https_proxy: "http://proxy.corp:8443",
      No_Proxy: "localhost,127.0.0.1",
      all_proxy: "socks5://proxy.corp:1080",
      NODE_EXTRA_CA_CERTS: "C:\\certs\\corp.pem",
      SSL_CERT_FILE: "C:\\certs\\ca-bundle.crt",
      SSL_CERT_DIR: "C:\\certs",
      REQUESTS_CA_BUNDLE: "C:\\certs\\requests.pem",
      XDG_CONFIG_HOME: "C:\\Users\\demo\\.config",
      XDG_DATA_HOME: "C:\\Users\\demo\\.local\\share",
      XDG_CACHE_HOME: "C:\\Users\\demo\\.cache",
      HOME: "C:\\Users\\demo",
      CLAUDE_CODE_GIT_BASH_PATH: "C:\\Program Files\\Git\\bin\\bash.exe",
      ANTHROPIC_BASE_URL: "https://anthropic.corp.example",
      CLAUDE_CODE_USE_BEDROCK: "1",
      CLAUDE_CODE_USE_VERTEX: "0",
      AWS_REGION: "eu-west-1",
      AWS_PROFILE: "bedrock-dev",
      CLAUDE_CONFIG_DIR: "C:\\Users\\demo\\.claude",
      OPENAI_BASE_URL: "https://openai.corp.example/v1",
      CODEX_HOME: "C:\\Users\\demo\\.codex",
      // Must NEVER pass:
      NODE_OPTIONS: "--require=./malicious.js",
      OPENAI_API_KEY: "sk-openai-secret",
      ANTHROPIC_API_KEY: "sk-ant-secret",
      OPENROUTER_API_KEY: "sk-or-secret",
      AWS_SECRET_ACCESS_KEY: "aws-secret-key",
      AWS_SESSION_TOKEN: "aws-session-token",
      AWS_ACCESS_KEY_ID: "AKIAEXAMPLE",
      GITHUB_TOKEN: "ghp_secret",
      FOO_CREDENTIALS: "cred-secret",
      DATABASE_URL: "postgres://secret",
    };

    const forClaude = agentsMod.agentEnv(sample, "claude", "win32") as Record<string, string>;
    for (const k of [
      "HTTP_PROXY", "https_proxy", "No_Proxy", "all_proxy",
      "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR", "REQUESTS_CA_BUNDLE",
      "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "HOME",
      "CLAUDE_CODE_GIT_BASH_PATH", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK",
      "CLAUDE_CODE_USE_VERTEX", "AWS_REGION", "AWS_PROFILE", "CLAUDE_CONFIG_DIR",
    ]) {
      expect(forClaude[k], `expected claude env to include ${k}`).toBe(sample[k]);
    }
    for (const blocked of [
      "NODE_OPTIONS", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY",
      "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_ACCESS_KEY_ID", "GITHUB_TOKEN",
      "FOO_CREDENTIALS", "DATABASE_URL", "OPENAI_BASE_URL", "CODEX_HOME",
    ]) {
      expect(forClaude[blocked], `expected claude env to exclude ${blocked}`).toBeUndefined();
    }

    const forCodex = agentsMod.agentEnv(sample, "codex", "win32") as Record<string, string>;
    for (const k of [
      "HTTP_PROXY", "https_proxy", "No_Proxy", "all_proxy",
      "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR", "REQUESTS_CA_BUNDLE",
      "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "HOME",
      "OPENAI_BASE_URL", "CODEX_HOME",
    ]) {
      expect(forCodex[k], `expected codex env to include ${k}`).toBe(sample[k]);
    }
    for (const blocked of [
      "NODE_OPTIONS", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY",
      "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_ACCESS_KEY_ID", "GITHUB_TOKEN",
      "FOO_CREDENTIALS", "DATABASE_URL",
      "CLAUDE_CODE_GIT_BASH_PATH", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK",
      "CLAUDE_CODE_USE_VERTEX", "AWS_REGION", "AWS_PROFILE", "CLAUDE_CONFIG_DIR",
    ]) {
      expect(forCodex[blocked], `expected codex env to exclude ${blocked}`).toBeUndefined();
    }

    // Also verify POSIX passes proxy, CA, XDG, HOME, and blocks NODE_OPTIONS
    const posix = agentsMod.agentEnv(sample, "claude", "linux") as Record<string, string>;
    expect(posix.http_proxy ?? posix.HTTP_PROXY).toBe(sample.HTTP_PROXY);
    expect(posix.https_proxy).toBe(sample.https_proxy);
    expect(posix.NODE_EXTRA_CA_CERTS).toBe(sample.NODE_EXTRA_CA_CERTS);
    expect(posix.XDG_CONFIG_HOME).toBe(sample.XDG_CONFIG_HOME);
    expect(posix.HOME).toBe(sample.HOME);
    expect(posix.ANTHROPIC_BASE_URL).toBe(sample.ANTHROPIC_BASE_URL);
    expect(posix.NODE_OPTIONS).toBeUndefined();
  });

  it("escapes %PATH%, !x!, and cmd metacharacters in .cmd/.bat paths and arguments so they reach the child unchanged", async () => {
    const spec = agentsMod.spawnSpec(
      "C:\\tools %PATH% !x! & (1)\\codex.cmd",
      ["%PATH%", "!x!", 'a ^ & | < > ( ) "quoted"'],
      { platform: "win32", env: { ComSpec: "C:\\Windows\\System32\\cmd.exe", SystemRoot: "C:\\Windows" } },
    ) as { file: string; args: string[]; options: Record<string, unknown> };
    expect(spec.args.slice(0, 4)).toEqual(["/d", "/v:off", "/s", "/c"]);
    expect(spec.options.shell).toBe(false);
    expect(spec.options.windowsVerbatimArguments).toBe(true);
    expect(spec.args[4]).toContain("^%PATH^%");
    expect(spec.args[4]).toContain("^!x^!");

    if (process.platform !== "win32") return;

    const { spawnSync } = await import("node:child_process");
    const root = tmpRoot("x24-s3-cmd-esc");
    cleanupDirs.push(root);
    const binDir = path.join(root, "bin %PATH% !x! ^ & (1)");
    fs.mkdirSync(binDir, { recursive: true });
    const echoJs = path.join(binDir, "echo.js");
    fs.writeFileSync(echoJs, 'console.log(JSON.stringify({argv: process.argv.slice(2), script: __filename}));');

    const pwnFile = path.join(root, "pwned.txt");
    const testArgs = [
      "%PATH%",
      "!x!",
      "val %PATH% !x! ^ & | < > ( ) end",
      `has "quote & echo BAD > ${pwnFile}" %PATH% !x!`,
      "%%PATH%%",
    ];

    for (const ext of [".cmd", ".bat"]) {
      const shimPath = path.join(binDir, `tool %PATH% !x!${ext}`);
      fs.writeFileSync(shimPath, `@echo off\r\n"${process.execPath}" "%~dp0echo.js" %*\r\n`);
      const realSpec = agentsMod.spawnSpec(shimPath, testArgs, {
        platform: "win32",
        env: { ...agentsMod.agentEnv(process.env, "codex", "win32"), x: "EXPANDED_X" },
      }) as { file: string; args: string[]; options: Record<string, unknown> };
      const res = spawnSync(realSpec.file, realSpec.args, { ...realSpec.options, encoding: "utf8" });
      expect(res.status, `exit status for ${ext}: ${res.stderr}`).toBe(0);
      expect(fs.existsSync(pwnFile)).toBe(false);
      const got = JSON.parse(res.stdout.trim()) as { argv: string[]; script: string };
      expect(got.script).toBe(echoJs);
      expect(got.argv).toEqual(testArgs);
    }

    // End-to-end createAgents with codex.cmd in a %PATH%/!x! folder and baseDir containing %PATH%/!x!
    const codexBin = path.join(root, "codex %PATH% !x!");
    writeFakeNodeCli(
      codexBin,
      "codex",
      'const fs=require("fs"),p=require("path");let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{const i=process.argv.indexOf("-o");const out=process.argv[i+1];fs.writeFileSync(p.join(p.dirname(out),"output","argv.json"),JSON.stringify(process.argv.slice(2)));fs.writeFileSync(out,"Safe run.\\nARTIFACTS: argv.json\\n");});',
    );
    const jobBase = path.join(root, "jobs %PATH% !x!");
    let done!: (job: { status: string; dir: string }) => void;
    const finished = new Promise<{ status: string; dir: string }>((r) => { done = r; });
    const agents = createAgents({
      baseDir: jobBase,
      logLine: () => {},
      onChange: () => {},
      cli: () => "codex",
      env: { ...process.env, PATH: `${codexBin}${path.delimiter}${process.env.PATH}`, x: "EXPANDED_X", NODE_OPTIONS: "--require=./nope.js" },
      openPath: () => {},
      showItem: () => {},
      announce: (job: { status: string; dir: string }) => done(job),
    });
    agents.start("check %PATH% and !x!");
    const job = await finished;
    expect(job.status).toBe("done");
    const argv = JSON.parse(fs.readFileSync(path.join(job.dir, "output", "argv.json"), "utf8")) as string[];
    expect(argv).toContain(job.dir);
    expect(argv).toContain(path.join(job.dir, "reply.txt"));
    expect(job.dir).toContain("%PATH%");
    expect(job.dir).toContain("!x!");
  }, 20000);

  it("runs a real .cmd shim in a folder with spaces and '&' without executing task metacharacters", async () => {
    const root = tmpRoot("x24-s3-cmd-real");
    cleanupDirs.push(root);
    const bin = path.join(root, "bin & tools");
    writeFakeNodeCli(
      bin,
      "claude",
      'const fs=require("fs");let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{fs.writeFileSync("output/prompt.txt",s);process.stdout.write("Ran safely.\\nARTIFACTS: prompt.txt\\n");});',
    );
    const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
    const pwnFile = path.join(root, "pwned.txt");

    let done!: (job: { status: string; dir: string; summary: string }) => void;
    const finished = new Promise<{ status: string; dir: string; summary: string }>((r) => { done = r; });
    const agents = createAgents({
      baseDir: path.join(root, "jobs & out"),
      logLine: () => {},
      onChange: () => {},
      cli: () => "claude",
      env,
      openPath: () => {},
      showItem: () => {},
      announce: (job: { status: string; dir: string; summary: string }) => done(job),
    });
    agents.start(`summarise notes & echo BAD > "${pwnFile}"`);
    const job = await finished;
    expect(job.status).toBe("done");
    expect(fs.existsSync(pwnFile)).toBe(false);
    const prompt = fs.readFileSync(path.join(job.dir, "output", "prompt.txt"), "utf8");
    expect(prompt).toContain(`summarise notes & echo BAD > "${pwnFile}"`);
  }, 20000);
});
