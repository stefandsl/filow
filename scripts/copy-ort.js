// Copies the ONNX Runtime web assets next to the app so Whisper works offline
// (transformers.js would otherwise fetch them from a CDN). Run by `npm run build -w apps/web`.
const fs = require("node:fs");
const path = require("node:path");
const { RUNTIME, copyRuntime } = require("./ort-files.js");

const root = path.join(__dirname, "..");
const candidates = [
  path.join(root, "node_modules", "onnxruntime-web", "dist"),
  path.join(root, "node_modules", "@huggingface", "transformers", "node_modules", "onnxruntime-web", "dist"),
];
const src = candidates.find((d) => fs.existsSync(d));
const dst = path.join(root, "apps", "web", "public", "ort");
if (!src) {
  console.error("onnxruntime-web not found: run npm install (on-device speech loads it from /ort/ only)");
  process.exit(1);
}
copyRuntime(src, dst);
console.log(`copied ${RUNTIME.length} ONNX runtime files to apps/web/public/ort`);
