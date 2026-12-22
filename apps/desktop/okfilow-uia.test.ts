// What Windows names on a screen, read by a helper process: the wrapper must never hang a question,
// never mix up answers, and map physical pixels to the grid of the display.
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
type Scan = { elements: unknown[]; ms: number; partial: boolean } | null;
type Reader = { start(): boolean; priority(low: boolean): Promise<number>; scan(rect: { x: number; y: number; width: number; height: number }, o?: { budgetMs?: number; timeoutMs?: number; max?: number; skip?: string[] }): Promise<Scan>; stop(): void; ready: boolean; running: boolean };
const { createElementReader, toGridElements, helperPath } = require("./okfilow-uia.js") as {
  createElementReader(o: { spawn?: unknown; exe?: string; platform?: string; log?: (l: string) => void; exists?: (f: string) => boolean; modelPrograms?: string }): Reader;
  toGridElements(rows: unknown, rect: { x: number; y: number; width: number; height: number }, screen: number): Array<{ name: string; type: string; screen: number; x1: number; y1: number; x2: number; y2: number }>;
  helperPath(dir?: string): string;
};

/** A stand-in for the helper program: records what it is sent and says what the test tells it to. */
function fakeHelper() {
  const sent: string[] = [];
  const procs: Array<EventEmitter & { stdout: EventEmitter & { setEncoding(): void }; stdin: { write(s: string): void; on(): void }; kill: ReturnType<typeof vi.fn> }> = [];
  const args: string[][] = [];
  const spawn = vi.fn((_exe: string, a: string[]) => {
    args.push(a);
    const p = Object.assign(new EventEmitter(), {
      stdout: Object.assign(new EventEmitter(), { setEncoding() {} }),
      stdin: { write: (s: string) => { sent.push(s); }, on() {} },
      kill: vi.fn(),
    });
    procs.push(p);
    return p;
  });
  const say = (line: string, i = procs.length - 1) => procs[i].stdout.emit("data", line);
  return { spawn, sent, procs, args, say };
}
const RECT = { x: 1920, y: 0, width: 1360, height: 768 };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("the helper's rows become elements on the display's grid", () => {
  it("maps physical pixels of a second screen to 0-1000 and drops what is malformed or centred off the display", () => {
    const got = toGridElements([
      ["Start", "Button", 1920, 720, 43, 48],
      ["  Firefox - 1 finestra  ", "Button", 2010, 720, 34, 48],
      ["off screen", "Button", 100, 100, 40, 40],
      ["", "Button", 2000, 10, 40, 40],
      ["flat", "Button", 2000, 10, 0, 40],
      ["text numbers", "Button", "a", 10, 40, 40],
      "nonsense",
    ], RECT, 2);
    expect(got).toEqual([
      { name: "Start", type: "Button", screen: 2, x1: 0, y1: 937.5, x2: 31.6, y2: 1000 },
      { name: "Firefox - 1 finestra", type: "Button", screen: 2, x1: 66.2, y1: 937.5, x2: 91.2, y2: 1000 },
    ]);
    // a display at 150%: the same physical arithmetic, whatever the scaling
    expect(toGridElements([["OK", "Button", 2880, 1620, 96, 54]], { x: 0, y: 0, width: 3840, height: 2160 }, 1)[0]).toMatchObject({ x1: 750, y1: 750, x2: 775, y2: 775 });
    expect(toGridElements("x", RECT, 1)).toEqual([]);
    expect(toGridElements(Array.from({ length: 700 }, (_, i) => [`n${i}`, "Button", 1930, 10, 20, 20]), RECT, 1)).toHaveLength(600);
  });
});

describe("password fields in the helper's answer", () => {
  it("a row flagged 1 goes to the model as a neutral \"password field\", whatever name it has", () => {
    const got = toGridElements([
      ["hunter2", "Edit", 1930, 10, 100, 20, 1],
      ["Password", "Edit", 1930, 40, 100, 20],
      ["also not a flag", "Edit", 1930, 70, 100, 20, true],
    ], RECT, 1);
    expect(got.map((e) => e.name)).toEqual(["password field", "Password", "also not a flag"]);
    expect(got[0]).toMatchObject({ type: "Edit", screen: 1, x1: 7.4, y1: 13, x2: 80.9, y2: 39.1 });
    const { isPasswordRow } = require("./okfilow-uia.js") as { isPasswordRow(r: unknown): boolean };
    expect([["a", "Edit", 1, 1, 9, 9, 1], ["a", "Edit", 1, 1, 9, 9], ["a", "Edit", 1, 1, 9, 9, "1"], "x"].map(isPasswordRow)).toEqual([true, false, false, false]);
  });

  it("the password search comes first and goes with the answer; without the list the scan is failed, with the search kept", async () => {
    const h = fakeHelper();
    const r = createElementReader({ spawn: h.spawn, exists: () => true, platform: "win32" });
    r.start();
    h.say('{"ready":true}\n');
    // the search first (a field at any depth, found by its own search), then the rows: one answer
    let p = r.scan(RECT, { front: "4242" } as never);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.sent.at(-1)).toBe("scan 1920 0 1360 768 600 600 - 4242\n");
    h.say('{"passwords":{"rects":[[1930,10,100,20]],"front":"ok","held":""}}\n');
    h.say('{"ms":20,"partial":false,"elements":[]}\n');
    await expect(p).resolves.toEqual({ ms: 20, partial: false, elements: [], passwords: { rects: [{ x: 1930, y: 10, width: 100, height: 20 }], front: "ok", held: "" } });
    // a search that timed out or failed in some window; an answer that is not one is held as failed
    for (const [line, held] of [['{"rects":[],"front":"timeout","held":"timeout"}', "timeout"], ['{"rects":[],"front":"ok","held":"failed"}', "failed"], ["null", "failed"], ['{"rects":[[1,2,0,5]],"front":"ok","held":""}', "failed"], ['{"rects":[],"front":"ok","held":"odd"}', "failed"], ['{"rects":[],"front":"elevated","held":"elevated"}', "failed"], ['{"rects":[],"covered":[[1,2,3,0]],"front":"ok","held":""}', "failed"]] as const) {
      p = r.scan(RECT);
      await vi.advanceTimersByTimeAsync(0);
      h.say(`{"passwords":${line}}\n`);
      h.say('{"ms":20,"partial":false,"elements":[]}\n');
      expect(((await p) as { passwords: { held: string } }).passwords.held).toBe(held);
    }
    // a window of a program run as administrator: its whole rectangle comes back to be blacked out, nothing held
    p = r.scan(RECT);
    await vi.advanceTimersByTimeAsync(0);
    h.say('{"passwords":{"rects":[],"covered":[[1000,200,600,500]],"front":"ok","held":""}}\n');
    h.say('{"ms":20,"partial":false,"elements":[]}\n');
    expect(((await p) as { passwords: unknown }).passwords).toEqual({ rects: [], covered: [{ x: 1000, y: 200, width: 600, height: 500 }], front: "ok", held: "" });
    // the walk failed after the search was told
    p = r.scan(RECT);
    await vi.advanceTimersByTimeAsync(0);
    h.say('{"passwords":{"rects":[[5,6,7,8]],"front":"ok","held":""}}\n');
    h.say('{"error":"scan failed"}\n');
    await expect(p).resolves.toEqual({ elements: [], ms: 0, partial: true, failed: true, passwords: { rects: [{ x: 5, y: 6, width: 7, height: 8 }], front: "ok", held: "" } });
    // the walk ran out of time after the search was told; its late answer is still not the next one's
    p = r.scan(RECT, { budgetMs: 100, timeoutMs: 300 });
    await vi.advanceTimersByTimeAsync(0);
    h.say('{"passwords":{"rects":[],"front":"none","held":""}}\n');
    await vi.advanceTimersByTimeAsync(300);
    await expect(p).resolves.toEqual({ elements: [], ms: 0, partial: true, failed: true, passwords: { rects: [], front: "none", held: "" } });
    h.say('{"ms":900,"partial":false,"elements":[["late","Button",1,1,9,9]]}\n');
    p = r.scan(RECT);
    await vi.advanceTimersByTimeAsync(0);
    h.say('{"passwords":{"rects":[],"front":"none","held":""}}\n');
    h.say('{"ms":20,"partial":false,"elements":[["mine","Button",2,2,9,9]]}\n');
    await expect(p).resolves.toEqual({ ms: 20, partial: false, elements: [["mine", "Button", 2, 2, 9, 9]], passwords: { rects: [], front: "none", held: "" } });
    // no search line and no list: nothing known, as before
    p = r.scan(RECT);
    await vi.advanceTimersByTimeAsync(0);
    h.say('{"error":"scan failed"}\n');
    await expect(p).resolves.toBeNull();
  });

  it("a scan that gives null says why: timeout (not ready, busy after a timeout, no answer), failed (error, helper ended), missing (not in this build)", async () => {
    const h = fakeHelper();
    const r = createElementReader({ spawn: h.spawn, exists: () => true, platform: "win32" });
    const why: string[] = [];
    const onMiss = (w: string) => why.push(w);
    r.start();
    await expect(r.scan(RECT, { onMiss } as never)).resolves.toBeNull(); // not ready yet
    h.say('{"ready":true}\n');
    let p = r.scan(RECT, { budgetMs: 100, timeoutMs: 300, onMiss } as never);
    await vi.advanceTimersByTimeAsync(300);
    await expect(p).resolves.toBeNull(); // no answer, not even the focus
    // the next one resolves null at once: the helper is still busy with the one that timed out
    await expect(r.scan(RECT, { onMiss } as never)).resolves.toBeNull();
    h.say('{"ms":900,"partial":false,"elements":[]}\n');
    p = r.scan(RECT, { onMiss } as never);
    await vi.advanceTimersByTimeAsync(0);
    h.say('{"error":"scan failed"}\n');
    await expect(p).resolves.toBeNull();
    p = r.scan(RECT, { onMiss } as never);
    await vi.advanceTimersByTimeAsync(0);
    h.procs[0].emit("exit", 1);
    await expect(p).resolves.toBeNull();
    expect(why).toEqual(["timeout", "timeout", "timeout", "failed", "failed"]);
    const none = createElementReader({ spawn: h.spawn, exists: () => false, platform: "win32" });
    const missing: string[] = [];
    await expect(none.scan(RECT, { onMiss: (w: string) => missing.push(w) } as never)).resolves.toBeNull();
    expect(missing).toEqual(["missing"]);
  });

  it("scanForShot tells why there is no scan, on Windows only", async () => {
    const { scanForShot } = require("./okfilow-uia.js") as { scanForShot(r: unknown, d: unknown[], o: unknown): { privacy(): Promise<{ scan: unknown; miss: string | null; rects: unknown[] }> } };
    const displays = [{ bounds: { x: 0, y: 0, width: 100, height: 100 } }];
    const toRect = (b: object) => b;
    const miss = async (reader: unknown, o: object = {}) => (await scanForShot(reader, displays, { pictures: true, toRect, platform: "win32", ...o }).privacy()).miss;
    expect(await miss({ scan: (_r: unknown, o: { onMiss(w: string): void }) => { o.onMiss("timeout"); return Promise.resolve(null); } })).toBe("timeout");
    expect(await miss({ scan: () => Promise.reject(new Error("x")) })).toBe("failed");
    expect(await miss({ scan: () => { throw new Error("x"); } })).toBe("failed");
    expect(await miss({ scan: async () => null })).toBe("failed");
    expect(await miss(null)).toBe("missing");
    expect(await miss({ scan: async () => null }, { toRect: undefined })).toBe("failed");
    expect(await miss({ scan: async () => null }, { toRect: () => { throw new Error("no"); } })).toBe("failed");
    expect(await miss({ scan: async () => ({ elements: [] }) })).toBeNull();
    // nothing to ask: not Windows, or no picture
    expect(await miss(null, { platform: "darwin" })).toBeNull();
    expect(await miss(null, { pictures: false })).toBeNull();
  });

  it("the helper reads IsPassword, flags the field and what is inside it, never writes its name, and never reads a value", () => {
    const cs = readFileSync(new URL("./native/uia/okfilow-uia.cs", import.meta.url), "utf8");
    expect(cs).toContain("cache.Add(AutomationElement.IsPasswordProperty);");
    expect(cs).toContain("bool secret = pair.Secret || Secret(child, true, type);");
    // three signals: IsPassword, the MSAA state protected, and for an edit window ES_PASSWORD or a password character
    expect(cs).toContain("if (IsPassword(get(AutomationElement.IsPasswordProperty))) return true;");
    expect(cs).toContain("(Convert.ToInt64(s) & STATE_SYSTEM_PROTECTED) != 0");
    expect(cs).toContain("if ((GetWindowLong(h, GWL_STYLE) & ES_PASSWORD) != 0) return true;");
    expect(cs).toContain("if (secret) keep(PASSWORD, type, r.X, r.Y, r.Width, r.Height, true, onTop);");
    expect(cs).toContain('(secret ? ",1]" : "]") });');
    // its own search of every window for password fields, at any depth, before the walk and with its own time
    expect(cs).toContain('early("{\\"passwords\\":" + Passwords(front, sx, sy, sw, sh, skip) + "}");');
    expect(cs).toContain("root.FindAll(TreeScope.Descendants, IS_PASSWORD)");
    expect(cs).toContain("new PropertyCondition(AutomationElement.IsPasswordProperty, true)");
    expect(cs).toContain("if (SecretEdit(h) && GetWindowRect(h, out r))");
    // the decisions (rounds, page retry, elevation) are run in "the password search decisions" below; here only that the helper uses them
    expect(cs).toContain("List<Search> searches = Decide.Rounds<Search>(");
    expect(cs).toContain("PASSWORD_MS, 3, searcher != null && searcher.IsAlive);");
    expect(cs).toContain("string page = Decide.PageReady(delegate(out string key) { return PageState(root, id, out key); }, blankBefore, PAGE_TRIES, delegate() { Thread.Sleep(PAGE_WAIT_MS); });");
    expect(cs).toContain('if (page == "timeout") { s.State = "timeout"; return; }');
    expect(cs).toContain('if (Decide.Cover(SELF_ELEVATED, Elevated(s.W.H))) { s.Covered = true; s.State = "ok"; return; }');
    expect(cs).toContain("return Decide.Summary(results, front, new Box(sx, sy, sx + sw, sy + sh));");
    expect(cs).toContain('page = id + ":" + string.Join(".", Array.ConvertAll(doc.GetRuntimeId(), ');
    expect(cs).toContain("if (!OpenProcessToken(process, TOKEN_QUERY, out token)) return true; // denied: a program above us");
    expect(cs).toMatch(/const int PASSWORD_MS = (\d+);/);
    // focus is never read: OK Filow's panel may have it by the time the picture is taken
    expect(cs).not.toMatch(/FocusedElement|GetFocus|GetForegroundWindow/);
    expect(cs).not.toMatch(/ValuePattern|ValueProperty|TextPattern|get_accValue/);
  });
});

// The decisions of the password search (okfilow-uia-decide.cs), compiled here with a small test program and
// run: a wrong rule fails here, not only a changed line of source. Windows only (the compiler ships with it).
describe.runIf(process.platform === "win32")("the password search decisions, run", () => {
  let ask: (lines: string[]) => string[];
  beforeAll(async () => {
    const path = require("node:path") as typeof import("node:path");
    const fs = require("node:fs") as typeof import("node:fs");
    const { execFileSync, spawnSync } = require("node:child_process") as typeof import("node:child_process");
    const { cscArgs, frameworkDir } = (await import("./native/uia/build.mjs")) as { cscArgs(fw: string, src: string[], out: string): string[]; frameworkDir(): string };
    const dir = path.resolve(__dirname, "../../tmp/uia-decide-test");
    fs.mkdirSync(dir, { recursive: true });
    const exe = path.join(dir, `decide-${process.pid}.exe`);
    const fw = frameworkDir();
    execFileSync(path.join(fw, "csc.exe"), cscArgs(fw, [path.join(__dirname, "native/uia/okfilow-uia-decide.cs"), path.join(__dirname, "native/uia/test/okfilow-uia-decide-test.cs")], exe), { stdio: "pipe", windowsHide: true });
    ask = (lines) => {
      const run = spawnSync(exe, [], { input: `${lines.join("\n")}\n`, encoding: "utf8", timeout: 15_000, windowsHide: true });
      return run.stdout.split(/\r?\n/).filter(Boolean);
    };
  }, 60_000);

  it("a window is blacked out instead of read when it runs as administrator or that is not known, unless we do too", () => {
    expect(ask(["cover 0 1", "cover 0 ?", "cover 0 0", "cover 1 1", "cover 1 ?"])).toEqual(["1", "1", "0", "0", "0"]);
  });

  it("an open menu or dialog comes before the page below it, and the most asked for cuts the page", () => {
    expect(ask(["layer Window", "layer Menu", "layer MenuBar", "layer Pane", "layer List"])).toEqual(["1", "1", "0", "0", "0"]);
    expect(ask([
      "order 4 Delete,Keep a,b,c,d",
      "order 2 Delete,Keep a,b",
      "order 1 Delete,Keep a,pw!,b",
      "order 9 - a,b",
      "order 0 Delete,pw! a",
    ])).toEqual(["Delete,Keep,a,b", "Delete,Keep", "Delete,pw!", "a,b", "pw!"]);
  });

  it("asks an empty browser page again; one that stays empty is a timeout unless the same page was blank before", () => {
    expect(ask([
      "page full:w-1 - 3",
      "page none - 3",
      "page empty:w-1,empty:w-1,full:w-1 - 3",
      "page empty:w-1 - 3",
      "page empty:w-1 w-1 3",
      // the same window with a new page (a login page loading after a blank one): asked again, a timeout
      "page empty:w-2 w-1 3",
    ])).toEqual([
      "ready reads=1 waits=0 blank=",
      "ready reads=1 waits=0 blank=",
      "came reads=3 waits=2 blank=",
      "timeout reads=4 waits=3 blank=w-1",
      "ready reads=1 waits=0 blank=w-1",
      "timeout reads=4 waits=3 blank=w-1/w-2",
    ]);
  });

  it("reads the window list again after each round, stops at the end of its time, and keeps windows never searched", () => {
    expect(ask([
      "rounds 1000 3 0 a,b|c|- 1,1 100,200,300",
      // a round that runs out of time ends the search: a window that opened meanwhile stays unsearched
      "rounds 1000 3 0 a,b|c|d 0 100",
      "rounds 1000 3 0 a|b|c 1 100,1000,1000",
      // an earlier search that has not ended: no round at all
      "rounds 1000 3 1 a|b 1 0",
      "rounds 1000 3 0 a|b|c|d 1 0",
    ])).toEqual([
      "all=a,b,c runs=a,b:900|c:800",
      "all=a,b,c runs=a,b:900",
      "all=a,b,c runs=a:900",
      "all=a runs=",
      "all=a,b,c,d runs=a:1000|b:1000|c:1000",
    ]);
  });

  it("answers with the fields, the whole of each unreadable window, the front window's state and why it holds", () => {
    const json = (s: string) => JSON.parse(s) as unknown;
    const [alone, seeThroughAbove, edge, fields, held, failedFirst] = ask([
      "summary 7 0,0,1360,768 7:ok:1:100,100,1281,680:-",
      // a window above it (a full-screen one, or a see-through WinUI one): the elevated window is still covered whole
      "summary 0 0,0,1360,768 1:ok:0:0,0,1360,768:- 7:ok:1:100,100,1281,680:-",
      // cut only to these screens
      "summary 0 0,0,2000,1080 7:ok:1:1900,100,2100,300:-",
      "summary 0 0,0,100,100 1:ok:0:0,0,100,100:10,10,20,20/200,200,210,210",
      "summary 2 0,0,10,10 1:timeout:0:0,0,1,1:- 2:failed:0:0,0,1,1:-",
      "summary 3 0,0,10,10 1:failed:0:0,0,1,1:- 2:timeout:0:0,0,1,1:-",
    ]);
    expect(json(alone)).toEqual({ rects: [], covered: [[100, 100, 1181, 580]], front: "ok", held: "" });
    expect(json(seeThroughAbove)).toEqual({ rects: [], covered: [[100, 100, 1181, 580]], front: "none", held: "" });
    expect(json(edge)).toEqual({ rects: [], covered: [[1900, 100, 100, 200]], front: "none", held: "" });
    expect(json(fields)).toEqual({ rects: [[10, 10, 10, 10]], covered: [], front: "none", held: "" });
    expect(json(held)).toEqual({ rects: [], covered: [], front: "failed", held: "failed" });
    expect(json(failedFirst)).toEqual({ rects: [], covered: [], front: "gone", held: "failed" });
  });

  it("never trusts another window to hide an unreadable one: no z-order or transparency rule in the helper", () => {
    const sources = ["./native/uia/okfilow-uia.cs", "./native/uia/okfilow-uia-decide.cs"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
    expect(sources).not.toMatch(/AboveEach|List<Box> Visible\(|Decide\.Visible|Layered|WS_EX_LAYERED|0x80000/);
  });});

describe("the reader", () => {
  it("waits for the walk, the desktop icons' extra 0.3 s and a margin before it gives an answer up", () => {
    const { SCAN_BUDGET_MS, SCAN_TIMEOUT_MS } = require("./okfilow-uia.js") as { SCAN_BUDGET_MS: number; SCAN_TIMEOUT_MS: number };
    expect(SCAN_TIMEOUT_MS).toBeGreaterThanOrEqual(1000 + SCAN_BUDGET_MS + 300 + 200);
    // the helper's own password search time is what the reader waits for first
    const cs = readFileSync(new URL("./native/uia/okfilow-uia.cs", import.meta.url), "utf8");
    expect(cs).toContain("const int PASSWORD_MS = 1000;");
    // the first search runs when the helper starts (UI Automation's first calls are slow; blank pages are learned),
    // and a question stops it after the window it is in and waits for it at most this long
    expect(cs).toContain("warm = new Thread(delegate() { try { Passwords(0, -32768, -32768, 65536, 65536, new HashSet<long>()); } catch { } });");
    expect(cs).toContain("const int WARM_WAIT_MS = 1100;");
    expect(cs).toContain("if (searcher.Join(left) && !stopWarm) return true;");
    expect(SCAN_TIMEOUT_MS).toBeGreaterThan(1100 + 1000);
  });

  it("does nothing off Windows: no process, scan gives null", async () => {
    const h = fakeHelper();
    const r = createElementReader({ spawn: h.spawn, platform: "darwin" });
    expect(r.start()).toBe(false);
    await expect(r.scan(RECT)).resolves.toBeNull();
    expect(h.spawn).not.toHaveBeenCalled();
  });

  it("starts the helper program itself (no PowerShell, no arguments, no window), and answers a scan with its rows", async () => {
    const h = fakeHelper();
    const r = createElementReader({ spawn: h.spawn, exists: () => true, platform: "win32", exe: "C:\\app\\okfilow-uia.exe" });
    expect(r.start()).toBe(true);
    expect(h.spawn.mock.calls[0][0]).toBe("C:\\app\\okfilow-uia.exe");
    expect(h.args[0]).toEqual([]);
    expect((h.spawn.mock.calls[0] as unknown[])[2]).toMatchObject({ windowsHide: true, detached: true });
    // not ready yet: no request is written, the question goes on without a list
    await expect(r.scan(RECT)).resolves.toBeNull();
    expect(h.sent).toEqual([]);
    h.say('{"ready":true}\n');
    const p = r.scan(RECT, { budgetMs: 500, skip: ["4242", "not a handle", "77"] });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.sent).toEqual(["scan 1920 0 1360 768 500 600 4242,77 -\n"]);
    // the answer may arrive in two chunks
    h.say('{"ms":210,"partial":false,"elements":[["Start","Button",');
    h.say('1920,720,43,48]]}\n');
    await expect(p).resolves.toEqual({ ms: 210, partial: false, elements: [["Start", "Button", 1920, 720, 43, 48]] });
    // nothing to leave out is "-"; the most names asked for is bounded
    void r.scan({ x: -1360, y: -200, width: 1360, height: 768 }, { max: 99999 });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.sent[1]).toBe("scan -1360 -200 1360 768 600 2400 - -\n");
  });

  it("gives up after the timeout, and the late answer is not taken for the next request's", async () => {
    const h = fakeHelper();
    const r = createElementReader({ spawn: h.spawn, exists: () => true, platform: "win32" });
    r.start();
    h.say('{"ready":true}\n');
    const first = r.scan(RECT, { budgetMs: 100, timeoutMs: 300 });
    await vi.advanceTimersByTimeAsync(300);
    await expect(first).resolves.toBeNull();
    // while that answer is outstanding nothing more is queued behind it: the next question goes on without a list
    await expect(r.scan({ ...RECT, x: 0 }, { budgetMs: 100, timeoutMs: 300 })).resolves.toBeNull();
    expect(h.sent).toHaveLength(1);
    h.say('{"ms":400,"partial":false,"elements":[["late","Button",1,1,9,9]]}\n');
    const third = r.scan({ ...RECT, x: 0 }, { budgetMs: 100, timeoutMs: 300 });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.sent).toHaveLength(2);
    h.say('{"ms":50,"partial":true,"elements":[["mine","Button",2,2,9,9]]}\n');
    await expect(third).resolves.toEqual({ ms: 50, partial: true, elements: [["mine", "Button", 2, 2, 9, 9]] });
  });

  it("a helper stuck in an app that does not answer is ended after ten seconds and a new one starts for a later question", async () => {
    const h = fakeHelper();
    const lines: string[] = [];
    const r = createElementReader({ spawn: h.spawn, exists: () => true, platform: "win32", log: (l) => lines.push(l) });
    r.start();
    h.say('{"ready":true}\n');
    const first = r.scan(RECT, { timeoutMs: 900 });
    await vi.advanceTimersByTimeAsync(900);
    await expect(first).resolves.toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    await expect(r.scan(RECT)).resolves.toBeNull();
    expect(h.procs[0].kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    await expect(r.scan(RECT)).resolves.toBeNull();
    expect(h.procs[0].kill).toHaveBeenCalledTimes(1);
    expect(lines.join("\n")).toContain("did not answer");
    // the old process's late words are not read by the new one
    await expect(r.scan(RECT)).resolves.toBeNull();
    expect(h.spawn).toHaveBeenCalledTimes(2);
    h.say('{"ready":true}\n', 1);
    const p = r.scan(RECT);
    await vi.advanceTimersByTimeAsync(0);
    h.say('{"ms":9000,"partial":false,"elements":[["old","Button",1,1,9,9]]}\n', 0);
    h.say('{"ms":40,"partial":false,"elements":[["new","Button",1,1,9,9]]}\n', 1);
    await expect(p).resolves.toMatchObject({ elements: [["new", "Button", 1, 1, 9, 9]] });
  });

  it("runs requests one after the other", async () => {
    const h = fakeHelper();
    const r = createElementReader({ spawn: h.spawn, exists: () => true, platform: "win32" });
    r.start();
    h.say('{"ready":true}\n');
    const a = r.scan(RECT), b = r.scan({ ...RECT, x: 0 });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.sent).toHaveLength(1);
    h.say('{"ms":1,"partial":false,"elements":[]}\n');
    await a;
    await vi.advanceTimersByTimeAsync(0);
    expect(h.sent).toHaveLength(2);
    h.say('{"ms":2,"partial":false,"elements":[]}\n');
    await expect(b).resolves.toMatchObject({ ms: 2 });
  });

  it("a helper that dies answers null, is started again for a later question, and is left alone after four starts", async () => {
    const h = fakeHelper();
    const lines: string[] = [];
    const r = createElementReader({ spawn: h.spawn, exists: () => true, platform: "win32", log: (l) => lines.push(l) });
    r.start();
    h.say('{"ready":true}\n');
    const p = r.scan(RECT);
    await vi.advanceTimersByTimeAsync(0);
    h.procs[0].emit("exit", 1);
    await expect(p).resolves.toBeNull();
    expect(lines.join("\n")).toContain("screen names helper ended (exit 1)");
    for (let i = 1; i < 4; i++) {
      await expect(r.scan(RECT)).resolves.toBeNull(); // started again, not ready yet
      expect(h.spawn).toHaveBeenCalledTimes(i + 1);
      h.procs[i].emit("exit", 1);
    }
    await expect(r.scan(RECT)).resolves.toBeNull();
    expect(h.spawn).toHaveBeenCalledTimes(4);
  });

  it("a broken reply or a spawn that throws is null, never an exception; stop ends the process", async () => {
    const h = fakeHelper();
    const r = createElementReader({ spawn: h.spawn, exists: () => true, platform: "win32" });
    r.start();
    h.say('{"ready":true}\n');
    const p = r.scan(RECT);
    await vi.advanceTimersByTimeAsync(0);
    h.say("not json\n");
    h.say('{"error":"scan failed"}\n');
    await expect(p).resolves.toBeNull();
    r.stop();
    expect(h.procs[0].kill).toHaveBeenCalled();
    expect(h.sent.at(-1)).toBe("quit\n");
    await expect(r.scan(RECT)).resolves.toBeNull();
    const bad = createElementReader({ spawn: () => { throw new Error("ENOENT"); }, exists: () => true, platform: "win32" });
    expect(bad.start()).toBe(false);
    await expect(bad.scan(RECT)).resolves.toBeNull();
  });
});

describe("the local model's priority", () => {
  const LOW = "low llama-server,ollama_llama_server\n";
  function ready(platform = "win32") {
    const h = fakeHelper();
    const lines: string[] = [];
    const r = createElementReader({ spawn: h.spawn, exists: () => true, platform, log: (l) => lines.push(l) });
    r.start();
    if (platform === "win32") h.say('{"ready":true}\n');
    return { ...h, r, lines };
  }

  it("goes down and back, said in one line", async () => {
    const { r, sent, say, lines } = ready();
    const down = r.priority(true);
    expect(sent).toEqual([LOW]);
    say('{"low":2}\n');
    await expect(down).resolves.toBe(2);
    expect(lines).toEqual(["okfilow: model priority low=2"]);
    const back = r.priority(false);
    say('{"normal":true}\n');
    await back;
    await r.priority(false);
    expect(sent).toEqual([LOW, "normal\n"]);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sent).toHaveLength(2);
  });

  it("comes back after 60 s, and a second press counts anew", async () => {
    const { r, sent } = ready();
    void r.priority(true);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(sent).toEqual([LOW]);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toEqual([LOW, "normal\n"]);
    void r.priority(true);
    await vi.advanceTimersByTimeAsync(30_000);
    void r.priority(true);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(sent).toEqual([LOW, "normal\n", LOW, LOW]);
  });

  it("its answers are never taken for a scan's, nor a scan's for its own", async () => {
    const { r, sent, say } = ready();
    const scan = r.scan(RECT);
    await vi.advanceTimersByTimeAsync(0);
    const down = r.priority(true);
    expect(sent[1]).toBe(LOW); // not queued behind the scan
    say('{"low":1}\n{"normal":true}\n');
    await expect(down).resolves.toBe(1);
    say('{"ms":1,"partial":false,"elements":[["a","Button",1,1,9,9]]}\n');
    await expect(scan).resolves.toMatchObject({ elements: [["a", "Button", 1, 1, 9, 9]] });
    void r.priority(false);
    const again = r.priority(true);
    say('{"normal":true}\n');
    say('{"low":3}\n');
    await expect(again).resolves.toBe(3);
  });

  it.each(["silent", "gone", "not ready", "other"])("carries on without it: %s", async (how) => {
    const { r, procs, lines, sent } = ready(how === "other" ? "darwin" : "win32");
    if (how === "not ready") procs[0].emit("exit", 1);
    lines.length = 0;
    const down = r.priority(true);
    if (how === "gone") procs[0].emit("exit", 1);
    if (how === "silent") await vi.advanceTimersByTimeAsync(500);
    await expect(down).resolves.toBe(0);
    expect(lines.filter((l) => l.includes("model priority"))).toEqual(how === "other" ? [] : ["okfilow: model priority low=0"]);
    expect(sent).toHaveLength(how === "silent" || how === "gone" ? 1 : 0);
  });

  it("at quit and from a hung helper it comes back before the process is ended", async () => {
    const { r, sent, procs } = ready();
    void r.priority(true);
    r.stop();
    expect(sent.at(-1)).toBe("quit\n");
    expect(procs[0].kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(procs[0].kill).toHaveBeenCalledTimes(1);

    const hung = ready();
    void hung.r.scan(RECT, { timeoutMs: 900 });
    await vi.advanceTimersByTimeAsync(900);
    void hung.r.priority(true);
    await vi.advanceTimersByTimeAsync(10_000);
    await hung.r.scan(RECT);
    expect(hung.sent.at(-1)).toBe("quit\n");
    expect(hung.procs[0].kill).not.toHaveBeenCalled();
    hung.procs[0].emit("exit", 0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(hung.procs[0].kill).not.toHaveBeenCalled();
  });

  it("an end right after the restore was asked for waits for it, until the helper says it is done or a bounded time", async () => {
    const quick = ready();
    void quick.r.priority(true);
    void quick.r.priority(false);
    quick.r.stop();
    expect(quick.procs[0].kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(quick.procs[0].kill).toHaveBeenCalledTimes(1);
    const done = ready();
    void done.r.priority(true);
    const back = done.r.priority(false);
    done.say('{"low":1}\n{"normal":true}\n');
    await expect(back).resolves.toBe(0);
    done.r.stop();
    expect(done.procs[0].kill).toHaveBeenCalledTimes(1);
    const silent = ready();
    void silent.r.priority(true);
    const never = silent.r.priority(false);
    await vi.advanceTimersByTimeAsync(2000);
    await expect(never).resolves.toBe(0);
  });

  it("touches only this user's programs of this session", () => {
    const cs = readFileSync(new URL("./native/uia/okfilow-uia.cs", import.meta.url), "utf8");
    expect(cs).toContain("if (p.Id == self.Id || p.SessionId != self.SessionId) return false;");
    expect(cs).toContain("return me.Equals(owner.User);");
    expect(cs).toContain("if (!Mine(p, self, user.User)) continue;");
    expect(cs).toContain("if (was == ProcessPriorityClass.Normal || was == ProcessPriorityClass.AboveNormal) {");
  });

  it("the panel decides, and only OK Filow's own windows may ask", () => {
    const main = readFileSync(new URL("./okfilow.js", import.meta.url), "utf8");
    expect(main).toContain('ipcMain.handle("okfilow:model-priority", guard((low) => uia?.priority?.(low === true) ?? 0));');
    expect(readFileSync(new URL("./okfilow-preload.js", import.meta.url), "utf8")).toContain('modelPriority: (low) => ipcRenderer.invoke("okfilow:model-priority", low),');
  });
});

describe("a build without the helper", () => {
  it("starts nothing, says so once, and every scan is null (pointing from the model's coordinates)", async () => {
    const h = fakeHelper();
    const lines: string[] = [];
    const r = createElementReader({ spawn: h.spawn, exists: () => false, platform: "win32", exe: "C:\\app\\okfilow-uia.exe", log: (l) => lines.push(l) });
    expect(r.start()).toBe(false);
    await expect(r.scan(RECT)).resolves.toBeNull();
    await expect(r.scan(RECT)).resolves.toBeNull();
    expect(h.spawn).not.toHaveBeenCalled();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("not in this build");
  });
});

describe("packaging", () => {
  it("the program is found outside app.asar, is built by npm run vendor, is shipped, and is unpacked", () => {
    expect(helperPath("/opt/Filow/resources/app.asar/apps/desktop").replace(/\\/g, "/")).toBe("/opt/Filow/resources/app.asar.unpacked/apps/desktop/native/uia/bin/okfilow-uia.exe");
    // in development there is no archive: the program built beside the module
    expect(helperPath("/src/apps/desktop").replace(/\\/g, "/")).toBe("/src/apps/desktop/native/uia/bin/okfilow-uia.exe");
    expect(existsSync(new URL("./native/uia/okfilow-uia.cs", import.meta.url))).toBe(true);
    // the PowerShell helper that compiled C# into the user's temp folder at every start is gone
    expect(existsSync(new URL("./okfilow-uia.ps1", import.meta.url))).toBe(false);
    const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { scripts: Record<string, string>; build: { files: string[]; asarUnpack: string[] } };
    expect(pkg.scripts.vendor).toContain("node native/uia/build.mjs");
    expect(pkg.build.files).toEqual(expect.arrayContaining(["okfilow-uia.js", "native/uia/bin/okfilow-uia.exe"]));
    expect(pkg.build.files.join("\n")).not.toMatch(/okfilow-uia\.(cs|ps1)|native\/uia\/\*\*/);
    expect(pkg.build.asarUnpack).toContain("native/uia/bin/**");
  });

  it("the helper gives no input and changes no window: no input, focus, window or network calls in its source", () => {
    const source = ["./native/uia/okfilow-uia.cs", "./native/uia/okfilow-uia-decide.cs"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
    // one message only, and it only reads: the password character of an edit window
    const sends = [...source.matchAll(/SendMessageTimeout\((?!IntPtr h)([^,]+), (\w+)/g)].map((m) => m[2]);
    expect([...new Set(sends)]).toEqual(["EM_GETPASSWORDCHAR"]);
    expect(source).toContain("EM_GETPASSWORDCHAR = 0xD2");
    const cs = source.replace(/SendMessageTimeout/g, "");
    expect(cs).not.toMatch(/SendInput|SendKeys|keybd_event|mouse_event|SetCursorPos|SetForegroundWindow|SetFocus|PostMessage|SendMessage|ShowWindow|SetWindowPos|Process\.Start|System\.Net|WebClient|HttpClient|File\.Write|Registry/i);
    // UI Automation and MSAA only read: no control pattern (Invoke, Value, Toggle, ExpandCollapse, ScrollItem...), no default action or selection
    expect(cs).not.toMatch(/Pattern\b|GetCurrentPattern|accDoDefaultAction|accSelect|\.Invoke\(|SetValue|Toggle|Expand|ScrollIntoView|SetFocus/);
    // the only Windows functions it calls: these
    const imports = [...source.matchAll(/\[DllImport\("(\w+\.dll)"[^\]]*\]\s*static extern \w+ (\w+)\(/g)].map((m) => `${m[1]} ${m[2]}`);
    expect([...new Set(imports)].sort()).toEqual(["advapi32.dll GetTokenInformation", "advapi32.dll OpenProcessToken", "dwmapi.dll DwmGetWindowAttribute", "kernel32.dll CloseHandle", "kernel32.dll OpenProcess", "oleacc.dll AccessibleObjectFromWindow", "user32.dll EnumChildWindows", "user32.dll EnumWindows", "user32.dll GetClassName", "user32.dll GetWindowLong", "user32.dll GetWindowRect", "user32.dll GetWindowThreadProcessId", "user32.dll IsIconic", "user32.dll IsWindowVisible", "user32.dll SendMessageTimeout", "user32.dll SetProcessDpiAwarenessContext"]);
  });

  it("is compiled by the .NET Framework's own csc.exe, for any CPU, against UI Automation and MSAA only", async () => {
    const { cscArgs, frameworkDir } = (await import("./native/uia/build.mjs")) as { cscArgs(fw: string, src: string, out: string): string[]; frameworkDir(windir: string, exists: (f: string) => boolean): string };
    const fw = "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319";
    const a = cscArgs(fw, "okfilow-uia.cs", "bin\\okfilow-uia.exe");
    expect(a).toEqual(expect.arrayContaining(["/target:exe", "/platform:anycpu", "/out:bin\\okfilow-uia.exe", "okfilow-uia.cs"]));
    expect(a.filter((x) => x.startsWith("/r:")).map((x) => x.replace(/^.*[\\/]/, ""))).toEqual(["UIAutomationClient.dll", "UIAutomationTypes.dll", "WindowsBase.dll", "Accessibility.dll"]);
    // 64-bit framework first; none at all gives "" (the build then fails on Windows)
    const has = (files: string[]) => (f: string) => files.some((x) => f.replace(/\\/g, "/").endsWith(x));
    expect(frameworkDir("C:\\Windows", has(["Framework64/v4.0.30319/csc.exe", "Framework64/v4.0.30319/WPF/UIAutomationClient.dll", "Framework/v4.0.30319/csc.exe", "Framework/v4.0.30319/WPF/UIAutomationClient.dll"])).replace(/\\/g, "/")).toMatch(/Framework64\/v4\.0\.30319$/);
    expect(frameworkDir("C:\\Windows", has(["Framework/v4.0.30319/csc.exe", "Framework/v4.0.30319/WPF/UIAutomationClient.dll"])).replace(/\\/g, "/")).toMatch(/\/Framework\/v4\.0\.30319$/);
    expect(frameworkDir("C:\\Windows", has(["Framework64/v4.0.30319/csc.exe"]))).toBe("");
  });
});

it("keeps Windows DataItem controls in the worksheet capture", () => {
  const source = readFileSync(new URL("./native/uia/okfilow-uia.cs", import.meta.url), "utf8");
  const allowed = source.match(/TYPES = new HashSet<string>\(new string\[\] \{([^}]+)\}/)?.[1];
  expect(allowed?.match(/"[^"]+"/g)).toContain('"DataItem"');
});

// The real program, built here with the compiler that ships with Windows (into the repository's own tmp
// folder) and asked about a rectangle far off every display: it starts, answers in the protocol, reads
// nothing, and ends when asked. Windows only.
describe.runIf(process.platform === "win32")("the real helper on Windows", () => {
  beforeEach(() => { vi.useRealTimers(); });

  it("finds a real password box (a WinForms TextBox with a password character) by its rectangle, and never prints its value", async () => {
    const path = require("node:path") as typeof import("node:path");
    const { spawn } = require("node:child_process") as typeof import("node:child_process");
    const { build } = (await import("./native/uia/build.mjs")) as { build(o: { outDir: string; log?: (l: string) => void }): string };
    const exe = build({ outDir: path.resolve(__dirname, "../../tmp/uia-test"), log: () => {} });
    const SECRET = "x24-not-a-real-password";
    // a small window of its own, in physical pixels, that tells where its password box is and its handle
    const script = [
      "Add-Type -AssemblyName System.Windows.Forms",
      "Add-Type -Namespace X24 -Name Dpi -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SetProcessDPIAware();'",
      "[X24.Dpi]::SetProcessDPIAware() | Out-Null",
      "$f = New-Object System.Windows.Forms.Form; $f.StartPosition = 'Manual'; $f.Left = 120; $f.Top = 120; $f.Width = 360; $f.Height = 160; $f.TopMost = $true; $f.ShowInTaskbar = $false",
      `$t = New-Object System.Windows.Forms.TextBox; $t.PasswordChar = '*'; $t.Text = '${SECRET}'; $t.Left = 20; $t.Top = 30; $t.Width = 200; $f.Controls.Add($t)`,
      "$f.add_Shown({ $r = $f.RectangleToScreen($t.Bounds); [Console]::Out.WriteLine(\"BOX $($f.Handle) $($r.X) $($r.Y) $($r.Width) $($r.Height)\"); [Console]::Out.Flush() })",
      "$k = New-Object System.Windows.Forms.Timer; $k.Interval = 30000; $k.add_Tick({ $f.Close() }); $k.Start()",
      "[System.Windows.Forms.Application]::Run($f)",
    ].join("\n");
    const form = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "-"], { stdio: ["pipe", "pipe", "ignore"] });
    form.stdin.end(script);
    try {
      const box = await new Promise<number[]>((ok, fail) => {
        let text = "";
        const timer = setTimeout(() => fail(new Error("the test window did not open")), 25_000);
        form.stdout.on("data", (d: Buffer) => {
          text += d;
          const m = /BOX (\d+) (-?\d+) (-?\d+) (\d+) (\d+)/.exec(text);
          if (m) { clearTimeout(timer); ok(m.slice(1).map(Number)); }
        });
      });
      const [hwnd, x, y, w, h] = box;
      const helper = spawn(exe, [], { stdio: ["pipe", "pipe", "ignore"] });
      // everything the helper printed, both rounds: the value must be in none of it
      let all = "";
      const said = await new Promise<string[]>((ok) => {
        let text = "";
        const timer = setTimeout(() => { helper.kill(); ok(text.split("\n")); }, 25_000);
        const scan = () => helper.stdin.write(`scan ${x - 50} ${y - 50} ${w + 100} ${h + 100} 300 600 - ${hwnd}\n`);
        let asked = 0;
        helper.stdout.on("data", (d: Buffer) => {
          text += d;
          all += d;
          if (text.includes('{"ready":true}') && !asked) { asked = 1; scan(); }
          const answers = text.split("\n").slice(0, -1).filter((l) => l.startsWith('{"passwords"')); // whole lines only
          // A cold UI Automation (a fresh CI runner) can use up the search's 1 s once: that answer is
          // "timeout" and fails closed, as it should. The finding is what is tested here, so ask once more.
          if (answers.length === 1 && asked === 1 && JSON.parse(answers[0]).passwords.front === "timeout" && /"elements":/.test(text)) { asked = 2; text = ""; setTimeout(scan, 1500); return; } // the late search ends first (cs: one searcher at a time)
          if (answers.length && /"elements":/.test(text)) { clearTimeout(timer); helper.stdin.end("quit\n"); helper.on("exit", () => ok(text.split("\n"))); }
        });
      });
      const passwords = JSON.parse(said.find((l) => l.startsWith('{"passwords"'))!).passwords;
      // another window on this PC may hold (a blank browser page seen for the first time); this one was searched and is fine
      expect(passwords.front).toBe("ok");
      expect(passwords.rects).toContainEqual([x, y, w, h]);
      expect(all).not.toContain(SECRET);
    } finally {
      form.kill();
    }
  }, 60_000);
  it("builds, says it is ready, answers a scan and a bad request, and quits", async () => {
    const path = require("node:path") as typeof import("node:path");
    const { build } = (await import("./native/uia/build.mjs")) as { build(o: { outDir: string; log?: (l: string) => void }): string };
    const exe = build({ outDir: path.resolve(__dirname, "../../tmp/uia-test"), log: () => {} });
    const r = createElementReader({ exe, platform: "win32" });
    expect(r.start()).toBe(true);
    for (let i = 0; i < 100 && !r.ready; i++) await new Promise((ok) => setTimeout(ok, 50));
    expect(r.ready).toBe(true);
    const got = await r.scan({ x: -100000, y: -100000, width: 10, height: 10 }, { budgetMs: 300, timeoutMs: 5000 });
    expect(got).toMatchObject({ partial: false, elements: [] });
    r.stop();
    const { spawnSync } = require("node:child_process") as typeof import("node:child_process");
    const run = spawnSync(exe, [], { input: "scan 1 2\nhello\nscan 0 0 10 10 300 600\nscan 0 0 10 10 300 600 12,abc\nscan -100000 -100000 10 10 300 600 1,2 77\nscan 0 0 10 10 300 600 - 7x\nquit\n", encoding: "utf8", timeout: 10_000 });
    // the password search comes first, on its own line: no window on these screens, so nothing searched; a bad front is a bad request
    const said = run.stdout.split("\n").filter(Boolean).map((l) => l.replace(/"ms":\d+/, '"ms":0'));
    expect(said[5]).toBe('{"passwords":{"rects":[],"covered":[],"front":"gone","held":""}}');
    expect(said.filter((_, i) => i !== 5)).toEqual(['{"ready":true}', '{"error":"bad request"}', '{"error":"bad request"}', '{"error":"bad request"}', '{"error":"bad request"}', '{"ms":0,"partial":false,"elements":[]}', '{"error":"bad request"}']);
    expect(run.status).toBe(0);
  }, 30_000);

  // Never the model's own programs: copies of the helper under a name of this test stand in for them.
  it("lowers only normal and above-normal programs of the names it is given, and puts back the class each had on every way out", async () => {
    const path = require("node:path") as typeof import("node:path");
    const os = require("node:os") as typeof import("node:os");
    const fs = require("node:fs") as typeof import("node:fs");
    const { spawn } = require("node:child_process") as typeof import("node:child_process");
    const { build } = (await import("./native/uia/build.mjs")) as { build(o: { outDir: string; log?: (l: string) => void }): string };
    const outDir = path.resolve(__dirname, "../../tmp/uia-priority-test");
    const exe = build({ outDir, log: () => {} });
    const name = `filow-priority-test-${process.pid}`;
    const copy = path.join(outDir, `${name}.exe`);
    fs.copyFileSync(exe, copy);
    const { PRIORITY_ABOVE_NORMAL: above, PRIORITY_NORMAL: normal, PRIORITY_BELOW_NORMAL: below, PRIORITY_LOW: idle } = os.constants.priority;
    const own = os.getPriority(process.pid); // the CI runner starts the tests below normal already
    const running: ReturnType<typeof spawn>[] = [];
    const program = () => { const p = spawn(copy, [], { windowsHide: true, stdio: ["pipe", "ignore", "ignore"] }); running.push(p); return p.pid!; };
    const becomes = (pid: number, value: number) => vi.waitFor(() => expect(os.getPriority(pid)).toBe(value), { timeout: 5000, interval: 20 });
    const reader = async () => {
      const r = createElementReader({ exe, platform: "win32", modelPrograms: name });
      r.start();
      await vi.waitFor(() => expect(r.ready).toBe(true), { timeout: 10_000 });
      return r;
    };
    try {
      const a = program(), b = program(), lower = program(), kept = program();
      os.setPriority(a, normal); os.setPriority(b, above); os.setPriority(lower, idle); os.setPriority(kept, below); // Ollama starts its runner above normal
      const r = await reader();
      expect(await r.priority(true)).toBe(2);
      expect([a, b, lower].map((pid) => os.getPriority(pid))).toEqual([below, below, idle]);
      // a second press before the first is over changes no record
      expect(await r.priority(true)).toBe(2);
      expect(os.getPriority(process.pid)).toBe(own);
      // nothing but what was lowered is put back: not the user's own choice, not one started meanwhile
      const later = program();
      os.setPriority(later, below);
      await r.priority(false);
      const untouched = () => expect([lower, kept, later].map((pid) => os.getPriority(pid))).toEqual([idle, below, below]);
      expect([a, b].map((pid) => os.getPriority(pid))).toEqual([normal, above]);
      untouched();
      // a class the user sets meanwhile is the one that comes back after a second press
      expect(await r.priority(true)).toBe(2);
      os.setPriority(b, normal);
      expect(await r.priority(true)).toBe(2);
      await r.priority(false);
      expect(os.getPriority(b)).toBe(normal);
      os.setPriority(b, above);
      // at quit
      expect(await r.priority(true)).toBe(2);
      r.stop();
      await becomes(a, normal);
      await becomes(b, above);
      // the app is killed: nothing asks for anything any more
      const app = spawn(process.execPath, ["-e", `const r=require(${JSON.stringify(require.resolve("./okfilow-uia.js"))}).createElementReader({exe:${JSON.stringify(exe)},modelPrograms:${JSON.stringify(name)}});r.start();setInterval(()=>r.ready&&r.priority(true),200)`], { windowsHide: true, stdio: "ignore" });
      running.push(app);
      await becomes(a, below);
      app.kill("SIGKILL");
      await becomes(a, normal);
      await becomes(b, above);
      untouched();
    } finally {
      for (const p of running) p.kill();
    }
  }, 60_000);
});

describe("the screenshot's companion (scanForShot, wired in okfilow.js capture)", () => {
  const { scanForShot } = require("./okfilow-uia.js") as { scanForShot(reader: unknown, displays: unknown[], o: { pictures: boolean; toRect?: (b: { x: number; y: number; width: number; height: number }) => { x: number; y: number; width: number; height: number }; skip?: string[]; platform?: string }): (indexes: number[], crops?: Array<{x:number;y:number;width:number;height:number}>) => Promise<Array<{ name: string; screen: number }>> };
  const displays = [{ bounds: { x: 0, y: 0, width: 1280, height: 720 } }, { bounds: { x: 1280, y: 0, width: 1360, height: 768 } }];
  const at150 = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x * 1.5, y: b.y * 1.5, width: b.width * 1.5, height: b.height * 1.5 });
  const reader = () => ({ scan: vi.fn(async (r: { x: number }) => ({ elements: [[r.x === 0 ? "Save" : "Open", "Button", r.x + 15, 15, 30, 30]] })) });

  it("no picture, no scan: the eye closed or Look at my screen off reads nothing", async () => {
    const r = reader();
    await expect(scanForShot(r, displays, { pictures: false, toRect: at150, platform: "win32" })([1, 2])).resolves.toEqual([]);
    expect(r.scan).not.toHaveBeenCalled();
    // off Windows, or without the conversion to physical pixels, nothing either
    await expect(scanForShot(r, displays, { pictures: true, toRect: at150, platform: "darwin" })([1, 2])).resolves.toEqual([]);
    await expect(scanForShot(r, displays, { pictures: true, platform: "win32" })([1, 2])).resolves.toEqual([]);
    await expect(scanForShot(null, displays, { pictures: true, toRect: at150, platform: "win32" })([1, 2])).resolves.toEqual([]);
    expect(r.scan).not.toHaveBeenCalled();
  });

  it("keeps the names inside a crop on its own 0-1000 grid", async () => {
    const rows = [["Outside","Button",15,15,30,30],["Inside","Button",300,300,30,30]];
    const finish = scanForShot({scan:async () => ({elements:rows})}, displays, {pictures:true,toRect:at150,platform:"win32"});
    expect(await finish([1,0],[{x:100,y:100,width:200,height:200}])).toEqual([
      {name:"Inside",type:"Button",screen:1,x1:500,y1:500,x2:600,y2:600},
    ]);
  });
  it("scans every screen in one walk, in physical pixels, leaves out OK Filow's own windows, and gives each screen its share and its screenshot's number", async () => {
    const rows = [["Save", "Button", 15, 15, 30, 30], ["Open", "Button", 1935, 15, 30, 30], ...Array.from({ length: 700 }, (_, i) => [`busy ${i}`, "Button", 1940, 40, 20, 20])];
    const r = { scan: vi.fn(async () => ({ elements: rows })) };
    const finish = scanForShot(r, displays, { pictures: true, toRect: at150, skip: ["77"], platform: "win32" });
    // started before the picture is taken: one request for both screens, room for a busy one
    expect(r.scan).toHaveBeenCalledTimes(1);
    expect(r.scan.mock.calls[0]).toEqual([{ x: 0, y: 0, width: 3960, height: 1152 }, { max: 2400, skip: ["77"], onMiss: expect.any(Function) }]);
    const got = await finish([1, 2]);
    expect(got.filter((e) => e.screen === 1).map((e) => e.name)).toEqual(["Save"]);
    // the busy screen keeps its share (300 of the 600), the other screen is not crowded out
    expect(got.filter((e) => e.screen === 2)).toHaveLength(300);
    expect(got.find((e) => e.screen === 2)?.name).toBe("Open");
    // one screen: 600 asked for; a display with no picture (0) names nothing
    const one = { scan: vi.fn(async () => ({ elements: rows })) };
    expect((await scanForShot(one, [displays[1]], { pictures: true, toRect: at150, platform: "win32" })([1]))).toHaveLength(600);
    expect(one.scan.mock.calls[0][1]).toEqual({ max: 600, skip: undefined, onMiss: expect.any(Function) });
    expect((await scanForShot(r, displays, { pictures: true, toRect: at150, platform: "win32" })([0, 1])).filter((e) => e.name === "Save")).toEqual([]);
    // a failed or missing scan, or no conversion of a display, is just no names
    const broken = { scan: vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce(null) };
    await expect(scanForShot(broken, displays, { pictures: true, toRect: at150, platform: "win32" })([1, 2])).resolves.toEqual([]);
    await expect(scanForShot(broken, displays, { pictures: true, toRect: at150, platform: "win32" })([1, 2])).resolves.toEqual([]);
    const badRect = scanForShot(r, displays, { pictures: true, toRect: () => { throw new Error("no"); }, platform: "win32" });
    await expect(badRect([1, 2])).resolves.toEqual([]);
  });

  it("a window handle is read as the helper expects it, and a window that is gone has none", () => {
    const { windowHandle } = require("./okfilow-uia.js") as { windowHandle(w: unknown): string };
    const b = Buffer.alloc(8); b.writeBigUInt64LE(4294967297n + 24844110n);
    expect(windowHandle({ getNativeWindowHandle: () => b })).toBe("4319811407");
    const b4 = Buffer.alloc(4); b4.writeUInt32LE(4242);
    expect(windowHandle({ getNativeWindowHandle: () => b4 })).toBe("4242");
    expect(windowHandle({ getNativeWindowHandle: () => { throw new Error("destroyed"); } })).toBe("");
  });

  it("okfilow.js starts the helper with OK Filow, scans only when pictures are taken, sends the names with the shot, and stops it at quit", () => {
    const main = readFileSync(new URL("./okfilow.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    const capture = main.slice(main.indexOf("async function capture("), main.indexOf("function status()"));
    expect(capture).toMatch(/scanForShot\(uia, ordered, \{ pictures: wantImages, toRect: [^\n]*dipToScreenRect\(null, b\)\), skip: allWindows\(\)\.map\(windowHandle\)\.filter\(Boolean\), front: wantImages \? noteFront\(\) : "" \}\)/);
    expect(capture.indexOf("scanForShot(")).toBeLessThan(capture.indexOf("await pendingInk"));
    // the scan starts before getSources, so the two run together
    expect(capture.indexOf("scanForShot(")).toBeLessThan(capture.indexOf("protectedSources("));
    expect(capture).toMatch(/pictured\[at\] = index;/);
    expect(capture).toMatch(/out\.elements = preview \? \[\] : await named\(pictured, crops\);\n\s*return out;/);
    const start = main.slice(main.indexOf("  function start() {"), main.indexOf("  function dispose() {"));
    expect(start).toMatch(/if \(cfg\(\)\.enabled && cfg\(\)\.seeScreen !== "off"\) uia\?\.start\(\);/);
    // turned on later: ready by the next question
    const apply = main.slice(main.indexOf("  function applyConfig("), main.indexOf("protectAll(hidden());", main.indexOf("  function applyConfig(")));
    expect(apply).toMatch(/if \(c\.enabled && c\.seeScreen !== "off"\) uia\?\.start\(\);/);
    const dispose = main.slice(main.indexOf("  function dispose() {"), main.indexOf("const releaseStt"));
    expect(dispose).toContain("uia?.stop()");
  });
});
