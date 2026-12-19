// The contract between the app (main process), its preloads and its pages, read from the code itself: every message a
// page sends has a handler of the right kind, every message the app sends has a listener, and every type a page
// declares by hand for a bridge is really there. They ship in one package, so there is no version to compare.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const DESKTOP = path.dirname(fileURLToPath(import.meta.url)), WEB = path.join(DESKTOP, "..", "web"), PACKAGES = path.join(DESKTOP, "..", "..", "packages");
const SKIP = new Set(["node_modules", "vendor", "dist", "build", "native", "licenses", "release", "tools", "public", ".next"]);
const filesIn = (dir: string, re: RegExp): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (SKIP.has(e.name) ? [] : filesIn(path.join(dir, e.name), re)) : re.test(e.name) && !/\.test\./.test(e.name) ? [path.join(dir, e.name)] : []);

type Kind = "invoke" | "send" | "handle" | "on" | "toPage" | "listen" | "unlisten" | "unhandle" | "unon";
type Call = { kind: Kind; channel: string; file: string };

/** Every message named in the sources, with helper functions (`appHandle`) and loops over written-out names followed. */
function messages(sources: Record<string, string>): { calls: Call[]; unread: string[] } {
  const calls: Call[] = [], unread: string[] = [], helpers = new Map<string, { kind: Kind; at: number }[]>();
  // A helper belongs to its file, but the two kinds of handler are also handed to other files (appHandle, appOn).
  const helperKey = (file: string, name: string, kind: Kind) => (kind === "handle" || kind === "on" ? name : `${file}:${name}`);
  const trees = Object.entries(sources).map(([file, text]) => ({ file, src: ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true) }));
  const each = (n: ts.Node, fn: (n: ts.Node) => void): void => { fn(n); ts.forEachChild(n, (c) => each(c, fn)); };

  const initOf = (src: ts.SourceFile, name: string): ts.Expression | undefined => {
    let found: ts.Expression | undefined;
    each(src, (n) => { if (ts.isVariableDeclaration(n) && n.name.getText(src) === name && n.initializer) found = n.initializer; });
    return found;
  };
  /** The values of a loop variable over names written out: `of ["a", "b"]`, or `of Object.entries(NAMES)`. */
  const loopValues = (src: ts.SourceFile, at: ts.Node, name: string): string[] | null => {
    for (let p: ts.Node | undefined = at; p; p = p.parent) {
      if (!ts.isForOfStatement(p) || !ts.isVariableDeclarationList(p.initializer)) continue;
      const v = p.initializer.declarations[0].name, over = p.expression;
      if (ts.isIdentifier(v) && v.text === name && ts.isArrayLiteralExpression(over) && over.elements.every(ts.isStringLiteralLike)) return over.elements.map((e) => (e as ts.StringLiteralLike).text);
      if (ts.isArrayBindingPattern(v) && v.elements[0]?.getText(src) === name && ts.isCallExpression(over) && over.expression.getText(src) === "Object.entries") {
        let table = initOf(src, over.arguments[0].getText(src));
        if (table && ts.isCallExpression(table)) table = table.arguments[0]; // Object.freeze({...})
        if (table && ts.isObjectLiteralExpression(table)) return table.properties.map((q) => (q.name as ts.StringLiteralLike).text);
      }
    }
    return null;
  };
  const names = (src: ts.SourceFile, a: ts.Expression | undefined): string[] | null => {
    if (!a) return null;
    if (ts.isStringLiteralLike(a)) return [a.text];
    if (ts.isIdentifier(a)) { const init = initOf(src, a.text); return init && ts.isStringLiteralLike(init) ? [init.text] : loopValues(src, a, a.text); }
    if (ts.isTemplateExpression(a) && a.templateSpans.length === 1) {
      const values = loopValues(src, a, a.templateSpans[0].expression.getText(src));
      return values && values.map((v) => a.head.text + v + a.templateSpans[0].literal.text);
    }
    return null;
  };
  const kindOf = (src: ts.SourceFile, n: ts.CallExpression): Kind | null => {
    if (!ts.isPropertyAccessExpression(n.expression)) return null;
    const on = n.expression.expression.getText(src), what = n.expression.name.text;
    if (/ipcRenderer$/.test(on)) return what === "invoke" ? "invoke" : what === "send" || what === "sendSync" ? "send" : what === "on" || what === "once" ? "listen" : /^(off|remove\w*)$/.test(what) ? "unlisten" : null;
    if (/ipcMain$/.test(on)) return what === "handle" || what === "handleOnce" ? "handle" : what === "on" || what === "once" ? "on" : what === "removeHandler" ? "unhandle" : /^(off|remove\w*)$/.test(what) ? "unon" : null;
    if (what !== "send" && what !== "postMessage") return null;
    if (/(webContents|sender|wc|contents|frame|prompterActions)\??$/i.test(on)) return "toPage";
    // whatever else the sender is called, but not a worker, a child process or a socket
    return what === "send" && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0]) && !/(worker|child|proc|process|ws|socket|port|res|reply)\??$/i.test(on) ? "toPage" : null;
  };

  const seen = new Set<ts.Node>();
  const take = (src: ts.SourceFile, file: string, n: ts.CallExpression, kind: Kind, arg: ts.Expression | undefined): boolean => {
    const found = names(src, arg);
    for (const channel of found ?? []) calls.push({ kind, channel, file });
    if (found && arg) seen.add(arg);
    return found !== null;
  };
  for (const { file, src } of trees) each(src, (n) => {
    const kind = ts.isCallExpression(n) ? kindOf(src, n) : null;
    if (!kind || !ts.isCallExpression(n)) return;
    const arg = n.arguments[0];
    if (take(src, file, n, kind, arg)) return;
    for (let p: ts.Node | undefined = n.parent; p && arg && ts.isIdentifier(arg); p = p.parent) {
      if (!ts.isFunctionLike(p)) continue;
      const at = p.parameters.findIndex((q) => q.name.getText(src) === arg.text);
      const name = p.name?.getText(src) ?? (ts.isVariableDeclaration(p.parent) ? p.parent.name.getText(src) : undefined);
      if (at >= 0 && name) { const key = helperKey(file, name, kind); helpers.set(key, [...(helpers.get(key) ?? []), { kind, at }]); return; } // one helper may add and take off
    }
    unread.push(`${file}: ${n.getText(src).split("\n")[0].slice(0, 60)}`);
  });
  for (const { file, src } of trees) each(src, (n) => {
    if (!ts.isCallExpression(n)) return;
    const called = ts.isIdentifier(n.expression) ? n.expression.text : ts.isPropertyAccessExpression(n.expression) && /^app[A-Z]/.test(n.expression.name.text) ? n.expression.name.text : null; // deps.appHandle, not router.handle
    if (!called) return;
    // listen(ipcMain, "ink:control", fn): the emitter is handed over, so that it can be taken off again
    if (n.arguments[0]?.getText(src) === "ipcMain" && take(src, file, n, "on", n.arguments[1])) return;
    for (const { kind, at } of helpers.get(`${file}:${called}`) ?? helpers.get(called) ?? []) if (!take(src, file, n, kind, n.arguments[at])) unread.push(`${file}: ${n.getText(src).split("\n")[0].slice(0, 60)}`);
  });
  // The net under all this: a name of one of our message families, handed to a call that was not understood.
  const families = new Set(calls.map((c) => c.channel).filter((c) => c.includes(":")).map((c) => c.split(":")[0]));
  for (const { file, src } of trees) each(src, (n) => {
    if (!ts.isCallExpression(n) || /^internalEvents\./.test(n.expression.getText(src))) return; // these never leave the main process
    for (const a of n.arguments) if (ts.isStringLiteralLike(a) && /^\w+(:\w+)+$/.test(a.text) && a.text !== "about:blank" && families.has(a.text.split(":")[0]) && !seen.has(a)) unread.push(`${file}: ${n.getText(src).split("\n")[0].slice(0, 60)}`);
  });
  return { calls, unread: [...new Set(unread)] };
}

/** What does not fit between the two sides. */
function misfits(calls: Call[]): string[] {
  const has = (kind: Kind, channel: string) => calls.some((c) => c.kind === kind && c.channel === channel);
  const answer: Record<Kind, Kind[]> = { invoke: ["handle"], send: ["on"], handle: ["invoke"], on: ["send"], toPage: ["listen"], listen: ["toPage"], unlisten: ["listen"], unhandle: ["handle"], unon: ["on"] };
  const bad = calls.filter((c) => !answer[c.kind].some((k) => has(k, c.channel))).map((c) => `${c.file}: ${c.kind} "${c.channel}" has no ${answer[c.kind].join(" or ")}`);
  return [...new Set(bad)].sort();
}

/** What a preload really gives its page. */
function exposed(file: string): Record<string, unknown> {
  const worlds: Record<string, unknown> = {};
  const electron = { webUtils: {}, contextBridge: { exposeInMainWorld: (name: string, api: unknown) => { worlds[name] = api; } }, ipcRenderer: { invoke: async () => null, send() {}, sendSync: () => ({}), on() {}, removeListener() {} } };
  const load = createRequire(path.join(DESKTOP, file));
  const run = vm.runInNewContext(`(function (require, module, process, window, document, location) {${fs.readFileSync(path.join(DESKTOP, file), "utf8")}\n})`, { console, setTimeout, clearTimeout, URL });
  run((id: string) => (id === "electron" ? electron : load(id)), {}, { env: {}, argv: [], platform: process.platform }, { addEventListener() {} }, { addEventListener() {}, documentElement: { dataset: {} } }, { origin: "http://127.0.0.1", pathname: "/" });
  return worlds;
}

/** How many values a function takes: `length` stops at the first default value. */
function taken(fn: unknown): number {
  const text = String(fn);
  for (const code of [`(${text})`, `({${text}})`]) {
    const src = ts.createSourceFile("fn.js", code, ts.ScriptTarget.Latest, true);
    if ((src as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics.length) continue;
    let found: ts.SignatureDeclaration | undefined;
    const walk = (n: ts.Node): void => { if (!found && ts.isFunctionLike(n)) found = n; else if (!found) ts.forEachChild(n, walk); };
    walk(src);
    if (found) return found.parameters.some((p) => ts.isParameter(p) && p.dotDotDotToken) ? Infinity : found.parameters.length;
  }
  return Infinity; // a built-in or bound function: not known
}

/** Where a type promises a page more than the bridge has. */
function broken(checker: ts.TypeChecker, type: ts.Type, real: unknown, at: string, depth = 0): string[] {
  if (type.flags & ts.TypeFlags.Any) return depth ? [] : [`${at} has a type that cannot be read`];
  return checker.getPropertiesOfType(type).flatMap((p) => {
    if (depth > 4) return [];
    const want = checker.getNonNullableType(checker.getTypeOfSymbol(p)), got = (real as Record<string, unknown>)?.[p.name], name = `${at}.${p.name}`;
    const call = want.getCallSignatures()[0];
    if (got === undefined) return [`${name} is not in the app`];
    if (call) {
      if (typeof got !== "function") return [`${name} is not a function in the app`];
      const takes = taken(got);
      return call.parameters.length > takes ? [`${name} is called with ${call.parameters.length} values, the app takes ${takes}`] : [];
    }
    if (typeof got === "function") return [`${name} is a function in the app`];
    return typeof got === "object" && got ? broken(checker, want, got, name, depth + 1) : [];
  });
}

it("counts the values a bridge function takes", () => {
  expect([(a: unknown, b = null) => [a, b], (...all: unknown[]) => all, { m(a: unknown) { return a; } }.m, () => 0].map(taken)).toEqual([2, Infinity, 1, 0]);
});

describe("the app, its preloads and its pages", () => {
  it("have a handler for every message and a listener for every answer", () => {
    const sources = Object.fromEntries(filesIn(DESKTOP, /\.js$/).map((f) => [path.relative(DESKTOP, f).replace(/\\/g, "/"), fs.readFileSync(f, "utf8")]));
    const { calls, unread } = messages(sources);
    expect(calls.filter((c) => c.kind === "invoke" || c.kind === "send").length).toBeGreaterThan(150);
    expect(misfits(calls)).toEqual([]);
    // Names put together while running: one generic pipe for the ink layer. A new entry here is a message this test cannot see.
    expect(unread.filter((u) => !/^ink\/(controller|preload)\.js: .*"ink:" \+ /.test(u))).toEqual([]);
  });

  it("finds a missing handler, a wrong kind, a missing listener and a handler nobody calls", () => {
    const app = `const appHandle = (channel, fn) => ipcMain.handle(channel, fn); appHandle("a", f); ipcMain.on("b", f);
      for (const key of ["x", "y"]) ipcMain.on(\`ui:\${key}\`, f); win.webContents.send("news", 1);`;
    const page = `const listen = (channel, f) => { ipcRenderer.on(channel, f); return () => ipcRenderer.removeListener(channel, f); };
      ipcRenderer.invoke("a"); ipcRenderer.send("b"); ipcRenderer.send("ui:x"); ipcRenderer.send("ui:y"); listen("news", f);`;
    const check = (a: string, p: string) => misfits(messages({ "main.js": a, "preload.js": p }).calls);
    expect(check(app, page)).toEqual([]);
    expect(check(app, page + `ipcRenderer.invoke("c");`)).toEqual(['preload.js: invoke "c" has no handle']);
    expect(check(app.replace('"b"', '"bb"'), page)).toEqual(['main.js: on "bb" has no send', 'preload.js: send "b" has no on']);
    expect(check(app, page.replace('send("b")', 'invoke("b")'))).toEqual(['main.js: on "b" has no send', 'preload.js: invoke "b" has no handle']);
    expect(check(app, page.replace('listen("news"', 'listen("new"'))).toEqual(['main.js: toPage "news" has no listen', 'preload.js: listen "new" has no toPage']);
    expect(check(app, page + `ipcRenderer.removeListener("newz", f);`)).toEqual(['preload.js: unlisten "newz" has no listen']);
    // whatever the sender is called, and through a helper that sits on an object
    expect(check(app + `anyFrame.send("other");`, page)).toEqual(['main.js: toPage "other" has no listen']);
    expect(check(app + `deps.appHandle("d", f);`, page)).toEqual(['main.js: handle "d" has no invoke']);
    // ordinary code that only looks like a message
    const other = `protocol.handle("app", f); router.handle(req); worker.postMessage("stop"); ws.send("ping"); win.loadURL("about:blank"); ipcMain.handle("about:data", f); const handle = (channel, f) => ipcMain.handle(channel, f);`;
    const ordinary = messages({ "main.js": app + other, "preload.js": page + `ipcRenderer.invoke("about:data");` });
    expect([misfits(ordinary.calls), ordinary.unread]).toEqual([[], []]);
    // a call that is not understood is reported, not passed over
    expect(messages({ "main.js": app, "preload.js": page + `const { invoke } = ipcRenderer; invoke("ui:z");` }).unread).toEqual(['preload.js: invoke("ui:z")']);
    expect(check(app.replace('["x", "y"]', '["x"]'), page)).toEqual(['preload.js: send "ui:y" has no on']);
  });

  it("agree on every bridge type a page declares by hand", () => {
    const real = { ...exposed("preload.js"), ...exposed("okfilow-preload.js") };
    const files = [...filesIn(WEB, /\.tsx?$/), ...filesIn(PACKAGES, /\.tsx?$/)].filter((f) => /\b(filow|okFilow)\b/.test(fs.readFileSync(f, "utf8")));
    const config = ts.parseJsonConfigFileContent(ts.readConfigFile(path.join(WEB, "tsconfig.json"), ts.sys.readFile).config, ts.sys, WEB);
    const program = ts.createProgram(files, { ...config.options, noEmit: true }), checker = program.getTypeChecker(), wrong: string[] = [];
    const places = { filow: 0, okFilow: 0 };
    for (const file of files) {
      const src = program.getSourceFile(file)!;
      const check = (n: ts.Node, type: ts.Type) => {
        for (const name of ["filow", "okFilow"] as const) {
          const own = type.getProperty(name);
          if (!own) continue;
          places[name]++;
          const line = src.getLineAndCharacterOfPosition(n.getStart()).line + 1;
          wrong.push(...broken(checker, checker.getNonNullableType(checker.getTypeOfSymbol(own)), real[name], name).map((w) => `${path.basename(file)}:${line} ${w}`));
        }
      };
      const global = (n: ts.Expression | undefined): boolean => !!n && /^\(*(globalThis|window|self)( as unknown)?\)*$/.test(n.getText(src));
      const walk = (n: ts.Node): void => {
        // What the page believes the app put there: (window as X), const w: X = window, interface Window { ... }
        if (ts.isAsExpression(n) && global(n.expression) && n.type.kind !== ts.SyntaxKind.UnknownKeyword) check(n, checker.getTypeFromTypeNode(n.type));
        else if (ts.isVariableDeclaration(n) && n.type && global(n.initializer)) check(n, checker.getTypeFromTypeNode(n.type));
        else if (ts.isInterfaceDeclaration(n) && n.name.text === "Window") check(n, checker.getTypeAtLocation(n));
        ts.forEachChild(n, walk);
      };
      walk(src);
    }
    expect(wrong).toEqual([]);
    expect(places.filow).toBeGreaterThan(10);
    expect(places.okFilow).toBeGreaterThan(0);
  }, 60_000);
});
