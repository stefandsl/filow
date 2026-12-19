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

const DESKTOP = path.dirname(fileURLToPath(import.meta.url)), WEB = path.join(DESKTOP, "..", "web");
const SKIP = new Set(["node_modules", "vendor", "dist", "build", "native", "licenses", "release", "tools", "public", ".next"]);
const filesIn = (dir: string, re: RegExp): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (SKIP.has(e.name) ? [] : filesIn(path.join(dir, e.name), re)) : re.test(e.name) && !/\.test\./.test(e.name) ? [path.join(dir, e.name)] : []);

type Kind = "invoke" | "send" | "handle" | "on" | "toPage" | "listen";
type Call = { kind: Kind; channel: string; file: string };

/** Every message named in the sources, with helper functions (`appHandle`) and loops over written-out names followed. */
function messages(sources: Record<string, string>): { calls: Call[]; unread: string[] } {
  const calls: Call[] = [], unread: string[] = [], helpers = new Map<string, { kind: Kind; at: number }>();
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
    if (/ipcRenderer$/.test(on)) return what === "invoke" ? "invoke" : what === "send" || what === "sendSync" ? "send" : what === "on" || what === "once" ? "listen" : null;
    if (/ipcMain$/.test(on)) return what === "handle" || what === "handleOnce" ? "handle" : what === "on" || what === "once" ? "on" : null;
    return what === "send" && /(webContents|sender|wc|contents|frame|prompterActions)\??$/.test(on) ? "toPage" : null;
  };

  const take = (src: ts.SourceFile, file: string, n: ts.CallExpression, kind: Kind, arg: ts.Expression | undefined): boolean => {
    const found = names(src, arg);
    for (const channel of found ?? []) calls.push({ kind, channel, file });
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
      if (at >= 0 && name) { helpers.set(helperKey(file, name, kind), { kind, at }); return; }
    }
    unread.push(`${file}: ${n.getText(src).split("\n")[0].slice(0, 60)}`);
  });
  for (const { file, src } of trees) each(src, (n) => {
    if (!ts.isCallExpression(n) || !ts.isIdentifier(n.expression)) return;
    // listen(ipcMain, "ink:control", fn): the emitter is handed over, so that it can be taken off again
    if (n.arguments[0]?.getText(src) === "ipcMain" && take(src, file, n, "on", n.arguments[1])) return;
    const helper = helpers.get(`${file}:${n.expression.text}`) ?? helpers.get(n.expression.text);
    if (helper && !take(src, file, n, helper.kind, n.arguments[helper.at])) unread.push(`${file}: ${n.getText(src).split("\n")[0].slice(0, 60)}`);
  });
  return { calls, unread };
}

/** What does not fit between the two sides. */
function misfits(calls: Call[]): string[] {
  const has = (kind: Kind, channel: string) => calls.some((c) => c.kind === kind && c.channel === channel);
  const answer: Record<Kind, Kind[]> = { invoke: ["handle"], send: ["on"], handle: ["invoke"], on: ["send"], toPage: ["listen"], listen: ["toPage"] };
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

/** Where a type promises a page more than the bridge has. */
function broken(checker: ts.TypeChecker, type: ts.Type, real: unknown, at: string, depth = 0): string[] {
  return checker.getPropertiesOfType(type).flatMap((p) => {
    if (!p.valueDeclaration || depth > 4) return [];
    const want = checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(p, p.valueDeclaration)), got = (real as Record<string, unknown>)?.[p.name], name = `${at}.${p.name}`;
    const call = want.getCallSignatures()[0];
    if (got === undefined) return [`${name} is not in the app`];
    if (call) {
      if (typeof got !== "function") return [`${name} is not a function in the app`];
      const takesAll = /^\s*(async\s*)?\(?[^)=]*\.\.\./.test(String(got));
      return !takesAll && call.parameters.length > got.length ? [`${name} is called with ${call.parameters.length} values, the app takes ${got.length}`] : [];
    }
    return typeof got === "object" && got ? broken(checker, want, got, name, depth + 1) : [];
  });
}

describe("the app, its preloads and its pages", () => {
  it("have a handler for every message and a listener for every answer", () => {
    const sources = Object.fromEntries(filesIn(DESKTOP, /\.js$/).map((f) => [path.relative(DESKTOP, f).replace(/\\/g, "/"), fs.readFileSync(f, "utf8")]));
    const { calls, unread } = messages(sources);
    expect(calls.filter((c) => c.kind === "invoke" || c.kind === "send").length).toBeGreaterThan(150);
    expect(misfits(calls)).toEqual([]);
    // Names put together while running: one generic pipe for the ink layer. A new entry here is a message this test cannot see.
    expect(unread.map((u) => u.split(":")[0]).sort()).toEqual(["ink/controller.js", "ink/preload.js"]);
  });

  it("finds a missing handler, a wrong kind, a missing listener and a handler nobody calls", () => {
    const app = `const appHandle = (channel, fn) => ipcMain.handle(channel, fn); appHandle("a", f); ipcMain.on("b", f);
      for (const key of ["x", "y"]) ipcMain.on(\`ui:\${key}\`, f); win.webContents.send("news", 1);`;
    const page = `ipcRenderer.invoke("a"); ipcRenderer.send("b"); ipcRenderer.send("ui:x"); ipcRenderer.send("ui:y"); ipcRenderer.on("news", f);`;
    const check = (a: string, p: string) => misfits(messages({ "main.js": a, "preload.js": p }).calls);
    expect(check(app, page)).toEqual([]);
    expect(check(app, page + `ipcRenderer.invoke("c");`)).toEqual(['preload.js: invoke "c" has no handle']);
    expect(check(app.replace('"b"', '"bb"'), page)).toEqual(['main.js: on "bb" has no send', 'preload.js: send "b" has no on']);
    expect(check(app, page.replace('send("b")', 'invoke("b")'))).toEqual(['main.js: on "b" has no send', 'preload.js: invoke "b" has no handle']);
    expect(check(app, page.replace('on("news"', 'on("new"'))).toEqual(['main.js: toPage "news" has no listen', 'preload.js: listen "new" has no toPage']);
    expect(check(app.replace('["x", "y"]', '["x"]'), page)).toEqual(['preload.js: send "ui:y" has no on']);
  });

  it("agree on every bridge type a page declares by hand", () => {
    const real = { ...exposed("preload.js"), ...exposed("okfilow-preload.js") };
    const files = filesIn(WEB, /\.tsx?$/).filter((f) => /\b(filow|okFilow)\??:/.test(fs.readFileSync(f, "utf8")));
    const config = ts.parseJsonConfigFileContent(ts.readConfigFile(path.join(WEB, "tsconfig.json"), ts.sys.readFile).config, ts.sys, WEB);
    const program = ts.createProgram(files, { ...config.options, noEmit: true }), checker = program.getTypeChecker(), wrong: string[] = [];
    const places = { filow: 0, okFilow: 0 };
    for (const file of files) {
      const src = program.getSourceFile(file)!;
      const walk = (n: ts.Node): void => {
        // (globalThis as { filow?: ... }): what the page believes the app put there
        if (ts.isPropertySignature(n) && n.type && ts.isTypeLiteralNode(n.parent) && ts.isAsExpression(n.parent.parent)) {
          const name = n.name.getText(src);
          if (name === "filow" || name === "okFilow") {
            places[name]++;
            const line = src.getLineAndCharacterOfPosition(n.getStart()).line + 1;
            wrong.push(...broken(checker, checker.getNonNullableType(checker.getTypeFromTypeNode(n.type)), real[name], name).map((w) => `${path.relative(WEB, file)}:${line} ${w}`));
          }
        }
        ts.forEachChild(n, walk);
      };
      walk(src);
    }
    expect(wrong).toEqual([]);
    expect(places.filow).toBeGreaterThan(10);
    expect(places.okFilow).toBeGreaterThan(0);
  }, 60_000);
});
