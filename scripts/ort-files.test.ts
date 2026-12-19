import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const { RUNTIME, copyRuntime, dropBundledCopies, notServed } = createRequire(import.meta.url)("./ort-files.js") as {
  RUNTIME: string[];
  copyRuntime(src: string, dst: string): void;
  dropBundledCopies(appDir: string): number;
  notServed(appDir: string): string[];
};

let dir: string;
const put = (file: string, text: string) => { const p = path.join(dir, file); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); return p; };
const has = (file: string) => fs.existsSync(path.join(dir, file));
const MEDIA = ".next/static/media/ort-wasm-simd-threaded.asyncify.ac1bbd7f.wasm";
const PANE = "public/powerpoint/assets/ort-wasm-simd-threaded.asyncify-CxOG5pUO.wasm";

beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "ort-files-")); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("the speech runtime in the built app", () => {
  it("is one pair of files: the other variants and what an earlier build left are not there", () => {
    for (const f of [...RUNTIME, "ort-wasm-simd-threaded.jsep.wasm", "ort.all.mjs"]) put(`dist/${f}`, f);
    put("ort/ort-wasm-simd-threaded.jspi.wasm", "old");
    copyRuntime(path.join(dir, "dist"), path.join(dir, "ort"));
    expect(fs.readdirSync(path.join(dir, "ort")).sort()).toEqual([...RUNTIME].sort());
  });

  it("stops the build when the package no longer has it, and keeps what is there", () => {
    put(`dist/${RUNTIME[0]}`, "x");
    put("ort/kept", "x");
    expect(() => copyRuntime(path.join(dir, "dist"), path.join(dir, "ort"))).toThrow(RUNTIME[1]);
    expect(has("ort/kept")).toBe(true);
  });

  it("the bundlers' copies go, the served one and other files stay", () => {
    put(`public/ort/${RUNTIME[1]}`, "wasm");
    put(MEDIA, "wasm"); put(PANE, "wasm"); put(".next/static/media/font.woff2", "font");
    expect(dropBundledCopies(dir)).toBe(8);
    expect([MEDIA, PANE, `public/ort/${RUNTIME[1]}`, ".next/static/media/font.woff2"].map(has)).toEqual([false, false, true, true]);
  });

  it("a copy with other bytes is not removed: the build stops", () => {
    put(`public/ort/${RUNTIME[1]}`, "wasm");
    put(PANE, "other");
    expect(() => dropBundledCopies(dir)).toThrow("not the runtime");
    expect(has(PANE)).toBe(true);
  });

  it("names a file that the built code asks for and /ort/ does not have, in the app and in the pane", () => {
    for (const f of RUNTIME) put(`public/ort/${f}`, "x");
    const own = `a="${RUNTIME[0]}",b="${RUNTIME[1]}"`;
    put(".next/static/chunks/1.js", `${own},c="static/media/${path.basename(MEDIA)}"`);
    put("public/powerpoint/assets/w.js", `${own},c="/powerpoint/assets/${path.basename(PANE)}"`);
    expect(notServed(dir)).toEqual([]);
    put(".next/static/chunks/2.js", 'x="ort-wasm-simd-threaded.jsep.mjs"');
    put("public/powerpoint/assets/v.js", 'x="ort-wasm-simd-threaded.wasm"');
    expect(notServed(dir)).toEqual(["ort-wasm-simd-threaded.jsep.mjs", "ort-wasm-simd-threaded.wasm"]);
  });
});
