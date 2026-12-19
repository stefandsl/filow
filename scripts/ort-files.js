// The ONNX runtime that on-device speech (packages/stt) and the gate's embeddings (apps/web/lib/gate) load in
// the browser. onnxruntime-web ships it in four variants, and both bundlers add their own copy of the one that
// is used: together about 108 MB that no page ever asks for. The app serves one pair of files, at /ort/
// (`wasmPaths` in the workers), and the build stops when the built code asks for another one.
const fs = require("node:fs");
const path = require("node:path");

/** What transformers.js loads, with WebGPU and without it. */
const RUNTIME = ["ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm"];
/** Where the bundlers put their own copy, in the standalone app: Next.js and the PowerPoint pane (Vite). */
const BUNDLED = [path.join(".next", "static", "media"), path.join("public", "powerpoint", "assets")];

const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, String(f))) : []);

/** Puts the runtime in `dst`, and nothing else: files left there by an earlier build go. */
function copyRuntime(src, dst) {
  const missing = RUNTIME.filter((f) => !fs.existsSync(path.join(src, f)));
  if (missing.length) throw new Error(`onnxruntime-web has no ${missing.join(", ")} (in ${src}): see scripts/ort-files.js`);
  fs.rmSync(dst, { recursive: true, force: true });
  fs.mkdirSync(dst, { recursive: true });
  for (const f of RUNTIME) fs.copyFileSync(path.join(src, f), path.join(dst, f));
}

/** Removes the bundlers' copies from the standalone app, only where /ort/ has the same bytes. Returns the bytes saved. */
function dropBundledCopies(appDir) {
  const served = fs.readFileSync(path.join(appDir, "public", "ort", RUNTIME[1]));
  let saved = 0;
  for (const dir of BUNDLED.map((d) => path.join(appDir, d))) {
    for (const f of files(dir).filter((p) => /^ort-wasm.*\.wasm$/.test(path.basename(p)))) {
      if (!served.equals(fs.readFileSync(f))) throw new Error(`${f} is not the runtime served at /ort/: see scripts/ort-files.js`);
      fs.rmSync(f);
      saved += served.length;
    }
  }
  return saved;
}

/** The runtime files that the built code names and /ort/ does not have; a bundler's copy has a hash in its name and is not asked for. */
function notServed(appDir) {
  const asked = new Set();
  for (const dir of [path.join(appDir, ".next", "static"), path.join(appDir, "public", "powerpoint")]) {
    for (const f of files(dir).filter((p) => /\.m?js$/.test(p))) {
      for (const [name] of fs.readFileSync(f, "utf8").matchAll(/ort-wasm[\w-]*(?:\.(?:asyncify|jsep|jspi))?\.(?:wasm|mjs)\b/g)) asked.add(name);
    }
  }
  return [...asked].filter((name) => !/\.asyncify-[\w-]+\.wasm$/.test(name) && !fs.existsSync(path.join(appDir, "public", "ort", name))).sort();
}

module.exports = { RUNTIME, copyRuntime, dropBundledCopies, notServed };
