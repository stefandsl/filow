import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { redact, reportLines, cutPersonal, lastWholeLines, reportable, LEFT_OUT } = require("./diag.js");

// Built from pieces so no key-shaped string sits in a tracked file (SUP-05 scans them).
const KEY_SHAPED = "sk-or-v1-" + "0123456789abcdef".repeat(2);

describe("the log lines of a report", () => {
  const at = "2026-12-19T10:00:00.000Z ";

  it("copies Filow's own lines and a crash with its stack, and only counts the rest", () => {
    const out = reportLines([
      `${at}startup: servers answering (900 ms)`,
      `${at}CRASH main: TypeError: x is not a function`, "    at run (D:\\Anna\\Filow (2)\\resources\\app.asar\\main.js:1:2)", "a line of the message",  "    at lost (main.js:3:4)",
      `${at}computer-use: {"text":"my password"}`, `${at}okfilow qa text: what I said`, `${at}somebody else's line`, "what another program printed",
      `${at}welcome: hardware scan 20 ms`, "",
    ].join("\r\n"), 6000);
    expect(out.split("\n")).toEqual([
      `${at}startup: servers answering (900 ms)`, `${at}CRASH main: TypeError: x is not a function`, "    at run (app.asar\\main.js:1:2)",
      `${at}welcome: hardware scan 20 ms`, "(6 other lines are not in this report)",
    ]);
  });

  it("does not take a longer word for a known kind, or a kind in the middle of a line", () => {
    for (const line of ["okfilowing: x", "s1-secret: x", "my okfilow: x", "Startup: x"]) expect(reportable(line), line).toBe(false);
  });

  // Each is a real shape: what Filow, Node, JSON.parse and other programs write around somebody's words.
  it.each([
    'okfilow: answer saved to D:\\Clients\\Anna Rossi\\answer 1',
    'okfilow: answer saved to /home/shared/Anna Rossi/answer',
    'okfilow: answer saved to \\\\server\\Anna Rossi',
    'okfilow overlay error: Failed to load file:///D:/Anna/x.js',
    'migration: could not copy x: ENOENT: no such file or directory, open \'D:\\Anna merger.pptx\'',
    'CRASH main: Error: ENOENT: no such file or directory, open \'/mnt/Anna/x\'',
    'okfilow panel error: Unexpected token \'x\', "x"Anna Rossi asked"... is not valid JSON',
    'okfilow: provider problem: 400 {"error":"bad \\"Anna\\" prompt, Anna',
    'okfilow: provider problem: said "and then Anna',
    'okfilow panel error: file:///home/Anna/plan.js', 'local AI: ~\\Clients\\Anna merger.txt', 'local AI: ~/Anna/x', 'local AI: open [/mnt/Anna/x]',
    'stt error: `Anna` failed', 'stt error: ‹Anna› failed', 'stt error: ‚Anna‘ failed', 'stt error: ＂Anna＂ failed',
    'stt error: „Anna“ failed', 'stt error: «Anna» failed', 'stt error: 「Anna」 failed', 'stt error: ‘Anna’ failed', 'stt error: “Anna” failed',
  ])("cuts the line before the user's words: %s", (line) => {
    const out = reportLines(at + line, 6000);
    expect(out).toContain("<cut>");
    expect(out).not.toMatch(/Anna|merger/);
    expect(out.startsWith(at + line.slice(0, 8))).toBe(true);
  });

  it("keeps a line without a quote or path whole, also one with an apostrophe, a slash or a time", () => {
    for (const line of ["dictation: typed 12 chars into Filow's own window directly", "tts: en voice 1 low 3/4 pieces, rtf 0.20", "10:00:00 AM  auto: local · clef 20 ms / free",
      "update: error 404 https://github.com/x"]) expect(cutPersonal(line)).toBe(line);
  });

  it("keeps a stack line only as a place in Filow's or Node's code", () => {
    const frames = (f: string) => reportLines(`${at}CRASH main: x\n${f}`, 6000).split("\n")[1];
    expect(frames("    at async D:\\Anna\\resources\\app.asar\\main.js:5:6")).toBe("    at (app.asar\\main.js:5:6)");
    expect(frames("    at Socket.emit (node:events:518:28)")).toBe("    at Socket.emit (node:events:518:28)");
    expect(frames("    at run (file:///D:/Anna/notes.js:1:2)")).toBe("    at <cut>");
    expect(frames("    at the office Anna said hello")).toBe("    at <cut>");
  });

  it("never starts in the middle of a line, and one endless line does not empty the report", () => {
    expect(lastWholeLines('10:00 "meeting with Anna"\n10:01 ok', 12)).toBe("10:01 ok");
    expect(lastWholeLines("a\nb", 10)).toBe("a\nb");
    expect(lastWholeLines("ab\ncd", 2)).toBe("cd");
    expect(lastWholeLines("x".repeat(50), 10)).toBe("");
    expect(reportLines(`${at}startup: one (1 ms)\n${at}stt: ${"x ".repeat(9000)}`, 6000)).toContain("startup: one");
  });

  it("masks a line before it shortens it, so no key is cut in half and kept", () => {
    for (let n = 540; n < 575; n++) expect(reportLines(`${at}stt: ${"x".repeat(n - at.length - 5)} ${KEY_SHAPED}`, 6000, redact)).not.toContain("sk-or");
  });

  it("says where a start failed, and why", () => {
    const main = require("node:fs").readFileSync(require("node:path").join(__dirname, "main.js"), "utf8");
    const shapes = [...main.matchAll(/logLine\(`(startup (?:failed at|watchdog)[^`]*)`/g)].map((m) => m[1].replace(/\$\{[^}]*\}/g, "x"));
    expect(shapes).toHaveLength(2);
    for (const s of shapes) expect(cutPersonal(s)).toBe(s);
  });

  it("reads a long log quickly", () => {
    const t = Date.now();
    reportLines(`${at}startup: x (1 ms)\n`.repeat(60_000), 6000);
    expect(Date.now() - t).toBeLessThan(1500);
    cutPersonal("a ".repeat(200_000));
    expect(Date.now() - t).toBeLessThan(3000);
  });

  it("keeps the newest lines that fit", () => {
    const out = reportLines(Array.from({ length: 100 }, (_, i) => `${at}startup: step ${i} (1 ms)`).join("\n"), 500);
    expect(out.length).toBeLessThanOrEqual(500);
    expect(out).toContain("step 99 ");
    expect(out).not.toContain("step 1 ");
    expect(out.startsWith(at)).toBe(true);
    expect(reportLines("", 500)).toBe("");
  });

  // A new kind of line is out of the report until somebody has looked at what it can hold.
  it("has every kind of line the app writes on one of its two lists", () => {
    const fs = require("node:fs"), path = require("node:path");
    const undecided: string[] = [];
    let seen = 0;
    for (const dir of [__dirname, path.join(__dirname, "ink")]) for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith(".js") || f === "action-loop.js") continue; // its log() makes the computer-use line
      for (const [, line] of fs.readFileSync(path.join(dir, f), "utf8").matchAll(/\blog(?:Line)?\([`"]([^`"$]{2,})/g)) {
        seen += 1;
        if (!reportable(line) && !LEFT_OUT.some((k: string) => line.startsWith(k))) undecided.push(`${f}: ${line}`);
      }
    }
    expect(seen).toBeGreaterThan(100);
    expect(undecided).toEqual([]);
  });

  it("gets another wording for a take-log line with the user's file, window or screen in it", () => {
    const fs = require("node:fs"), path = require("node:path");
    const read = (f: string) => fs.readFileSync(path.join(__dirname, "../web/components", f), "utf8");
    const calls = [...(read("Teleprompter.tsx") + read("useScreenSense.ts")).matchAll(/\b(?:pushLog|log)\((.*)\);/g)].map((m) => m[1]);
    const personal = calls.filter((c) => /file\.name|\$\{name\}|summary\.shows/.test(c));
    expect(personal).toHaveLength(3);
    for (const c of personal) {
      const forReport = c.slice(c.lastIndexOf(", ") + 2);
      expect(forReport, c).not.toMatch(/file\.name|\$\{name\}|summary\.shows/);
      expect(forReport, c).toMatch(/Imported a file|read\("read"\)|watching a \$\{kind\}/);
    }
    expect(read("Teleprompter.tsx")).toContain("takeLog?.(reported.current.join");
  });
});

describe("report redaction", () => {
  it("masks a live public link, keys, tokens, e-mails and LAN addresses", () => {
    const log = [
      "public link: error tunnel https://drives-pulling-agrees-ambassador.trycloudflare.com/session?x=1 failed",
      `OPENROUTER_API_KEY=${KEY_SHAPED}`,
      "Authorization: Bearer abcdefghijklmnopqrstuvwx",
      "ACCESS_PASSWORD=Zx81_qwertyuiop",
      "sent by mario.rossi@example.com",
      "LAN 192.168.1.23:4747 and 10.0.0.5 and 172.20.3.4; public 8.8.8.8 stays",
    ].join("\n");
    const out = redact(log);
    expect(out).not.toMatch(/trycloudflare/);
    expect(out).not.toMatch(/sk-or-v1-0123/);
    expect(out).not.toMatch(/abcdefghijklmnop/);
    expect(out).not.toMatch(/Zx81_qwertyuiop/);
    expect(out).not.toMatch(/mario\.rossi/);
    expect(out).not.toMatch(/192\.168\.1\.23|10\.0\.0\.5|172\.20\.3\.4/);
    expect(out).toMatch(/8\.8\.8\.8/);
    expect(out).toMatch(/<public link> failed/);
  });

  it("replaces the home folder with either separator, and the user name elsewhere in paths", () => {
    const out = redact("at C:\\Users\\Mario\\AppData\\x.js and C:/Users/Mario/.filow and D:\\Backup\\Mario\\y", { home: "C:\\Users\\Mario", user: "Mario" });
    expect(out).toBe("at ~\\AppData\\x.js and ~/.filow and D:\\Backup\\<user>\\y");
  });

  it("leaves ordinary log lines alone", () => {
    const line = "2026-11-09T13:42:00.651Z startup: servers answering (7750 ms)";
    expect(redact(line, { home: "C:\\Users\\Asus", user: "Asus" })).toBe(line);
  });
});
