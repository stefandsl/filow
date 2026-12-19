import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { redact, reportLines, blankQuoted, reportable, LEFT_OUT } = require("./diag.js");

// Built from pieces so no key-shaped string sits in a tracked file (SUP-05 scans them).
const KEY_SHAPED = "sk-or-v1-" + "0123456789abcdef".repeat(2);

describe("the log lines of a report", () => {
  const at = "2026-12-19T10:00:00.000Z ";

  it("copies Filow's own lines and a crash with its stack, and only counts the rest", () => {
    const out = reportLines([
      `${at}startup: servers answering (900 ms)`,
      `${at}CRASH main: TypeError: x is not a function`, "    at run (main.js:1:2)", "a line of the message",  "    at lost (main.js:3:4)",
      `${at}computer-use: {"text":"my password"}`, `${at}okfilow qa text: what I said`, `${at}somebody else's line`, "what another program printed",
      `${at}welcome: hardware scan 20 ms`, "",
    ].join("\r\n"), 6000);
    expect(out.split("\n")).toEqual([
      `${at}startup: servers answering (900 ms)`, `${at}CRASH main: TypeError: x is not a function`, "    at run (main.js:1:2)",
      `${at}welcome: hardware scan 20 ms`, "(6 other lines are not in this report)",
    ]);
  });

  it("does not take a longer word for a known kind, or a kind in the middle of a line", () => {
    for (const line of ["okfilowing: x", "s1-secret: x", "my okfilow: x", "Startup: x"]) expect(reportable(line), line).toBe(false);
  });

  it("blanks quoted text, also when the quote was cut off, and keeps the names of values", () => {
    expect(blankQuoted('okfilow: provider problem: "tell me about Anna" {"mode":"hold","n":3} \u201cmy plan\u201d \u00abciao\u00bb said "and the en')).toBe(
      'okfilow: provider problem: <text> {"mode":<text>,"n":3} <text> <text> said <text>');
    expect(reportLines(`${at}okfilow panel error: Unexpected token "my words" is not valid`, 6000)).not.toContain("my words");
  });

  it("keeps the newest lines that fit", () => {
    const out = reportLines(Array.from({ length: 100 }, (_, i) => `${at}startup: step ${i} (1 ms)`).join("\n"), 500);
    expect(out.length).toBeLessThanOrEqual(560);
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
