// Writes apps/desktop/THIRD_PARTY_NOTICES.md from the production SBOM (npm run sbom): every bundled npm
// package with its license and, where the package ships one, its license text. The desktop build copies
// it into resources/. Also names the speech model and its license (see apps/desktop/stt.js).
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const { CATALOGUE } = createRequire(import.meta.url)("../apps/desktop/stt.js");

const sbom = JSON.parse(fs.readFileSync("tmp/sbom.cdx.json", "utf8"));
const rows = [];
const walk = (arr) => {
  for (const c of arr || []) {
    rows.push(c);
    walk(c.components);
  }
};
walk(sbom.components);
rows.sort((a, b) => a.name.localeCompare(b.name));

const licenseText = (name) => {
  const dir = path.join("node_modules", ...name.split("/"));
  try {
    const f = fs.readdirSync(dir).find((n) => /^(licen[cs]e|copying|notice)(\.|$)/i.test(n));
    return f ? fs.readFileSync(path.join(dir, f), "utf8").trim() : "";
  } catch {
    return "";
  }
};

const out = [
  "# Third-party notices",
  "",
  "Filow is free software under GPL-3.0-or-later. It bundles the components below; each keeps its own license.",
  "Electron's own notices (Chromium and its dependencies) ship next to Filow.exe as LICENSES.chromium.html.",
  "",
  fs.readFileSync("apps/desktop/daily-lexicon/README.md", "utf8").trim().replace(/^# /, "## "),
  "",
  "## Speech models",
  "",
  "The on-device speech recognizers below are downloaded on request, the one each spoken language needs;",
  "none is bundled in the installer. The default is NVIDIA Nemotron 3.5 ASR streaming (0.6B), released by",
  "NVIDIA under the OpenMDW license. All are the ONNX exports made by the sherpa-onnx project (k2-fsa,",
  "Apache-2.0); each keeps its authors' license:",
  "",
  ...Object.values(CATALOGUE).map((m) => `- ${m.label} (${m.archive}): ${m.licence}`),
  "",
  "",
  "## Experimental wake word (downloaded only after explicit enable consent)",
  "",
  "The sherpa-onnx-kws-zipformer-zh-en-3M-2025-12-20 keyword model is downloaded from the official",
  "k2-fsa/sherpa-onnx GitHub kws-models release. Apache-2.0 is declared by the author at",
  "https://www.modelscope.cn/models/pkufool/icefall-kws-zipformer-zh-en-3M-2025-12-20 .",
  "Training data not stated: the model's training-data provenance remains an owner review item.",
  "The Google speech_embedding feature models melspectrogram.onnx and embedding_model.onnx are",
  "downloaded from dscripka/openWakeWord v0.5.1 on GitHub. Its README declares these embedding",
  "models Apache-2.0 (https://github.com/dscripka/openWakeWord#license). The original Google model",
  "card has not been verified; review it before shipping. No openWakeWord ready wake-word model",
  "(CC BY-NC-SA) is used. No model weights are bundled in the installer.",
  "The bundled background consists only of quantized speech embeddings derived from Common Voice",
  "22 dev recordings (CC0-1.0); no audio is bundled. wake-data/background.json records the split",
  "and source/checksum facts. tools/wake/export-background.cjs reproduces the feature file.",
  "The personal logistic head is trained locally by Filow from five user-accepted recordings.",
  "",
  "## Voice model",
  "",
  "The natural voice that Filow downloads on request is Supertonic 3 by Supertone Inc., in the int8 export",
  "made by the sherpa-onnx project (k2-fsa, Apache-2.0). It is not bundled in the installer. The model is",
  "released under the BigScience OpenRAIL-M license (https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE);",
  "its sample code is MIT. OpenRAIL-M allows commercial use and passes these use restrictions on to every user:",
  "you may not use the voice to break the law; to exploit or harm minors; to spread false information meant to",
  "harm others; to spread personal information that can harm someone; to publish machine-made audio without",
  "saying it is machine made; to defame, harass or impersonate people (no deepfakes); for fully automated",
  "decisions that harm someone's legal rights; to discriminate; to exploit the weaknesses of a group; for",
  "medical advice; or for justice, law enforcement, immigration or asylum decisions.",
  "",
  "## Dictation cleanup",
  "",
  "English dictations are written out by S1-mini by Superwhisper (https://huggingface.co/superwhisper/s1-mini),",
  "Copyright 2026 Superwhisper, a derivative of Qwen3-0.6B (Copyright 2024 Alibaba Cloud). It is released under",
  "the Apache License 2.0 with one additional term: it must keep its name, \"S1-mini\" by \"Superwhisper\", with",
  "that exact capitalization. The model is not bundled in the installer; Filow downloads the unmodified",
  "quantized file s1-mini-q4_k_m.gguf on request. Its LICENSE and NOTICE ship in licenses/s1-mini.",
  "It runs on this computer in llama.cpp's server program (https://github.com/ggml-org/llama.cpp, release b12284),",
  "MIT License, Copyright (c) 2023-2026 The ggml authors, bundled unmodified with the LLVM OpenMP runtime",
  "(Apache-2.0 with LLVM exceptions). Their license texts ship in licenses/llama.cpp.",
  "",
  "Italian, Russian, Romanian and Japanese dictations that the speech recognition left without a full stop get",
  "their full stops, commas, question marks and capitals from multilingual-punctuation-truecase-small",
  "(https://huggingface.co/Horizon-Labs/multilingual-punctuation-truecase-small), Copyright 2026 Horizon Labs,",
  "Apache License 2.0. It is a fine-tuned version of mmBERT-small (https://huggingface.co/jhu-clsp/mmBERT-small),",
  "MIT License, Copyright (c) the mmBERT authors (Johns Hopkins University CLSP), from which its weights and",
  "tokenizer files derive. The model is not bundled in the installer; Filow downloads the unmodified files",
  "onnx/model_quantized.onnx, tokenizer.json, tokenizer_config.json and config.json on request. Its LICENSE and",
  "NOTICE ship in licenses/truecase-small. It runs on this computer in ONNX Runtime (onnxruntime-node, MIT",
  "License, Copyright (c) Microsoft Corporation) with the tokenizer of @huggingface/tokenizers (Apache-2.0);",
  "both are listed with their license texts below.",
  "",
  "## Fonts",
  "",
  "The whiteboard sets formulas with KaTeX. Its math fonts (the KaTeX_* font files, 20 faces) ship inside the",
  "katex npm package and are bundled with Filow. They are published by Khan Academy and contributors under the",
  "MIT License: the LICENSE of https://github.com/KaTeX/KaTeX and of https://github.com/KaTeX/katex-fonts (the",
  "fonts' own repository), both read on 2026-11-11. The faces were originally generated from the MathJax fonts.",
  "The licence text is the katex entry below.",
  "",
  "The whiteboard is drawn with Excalidraw (@excalidraw/excalidraw, MIT, listed below), and its fonts ship with",
  "Filow so that nothing is loaded from the internet: Excalifont and Virgil (the Excalidraw project, SIL Open Font",
  "License 1.1), Xiaolai for Japanese (Xiaolai SC by lxgw, https://github.com/lxgw/kose-font, SIL OFL 1.1),",
  "Liberation Sans (the Liberation Fonts project, SIL OFL 1.1), Cascadia Code (Microsoft, SIL OFL 1.1), Nunito",
  "(the Nunito project authors, SIL OFL 1.1), Lilita One (Juan Montoreano, SIL OFL 1.1), Assistant (Ben Nathan,",
  "SIL OFL 1.1) and Comic Shanns (Shannon Miwa, MIT). The licences of Virgil, Xiaolai, Nunito, Assistant and",
  "Comic Shanns were read from their GitHub repositories on 2026-11-12; the others are as the Excalidraw project",
  "states them. The files are the unmodified ones of the @excalidraw/excalidraw 0.18.1 package.",
  "",
  "## Code adapted from excalidraw-mcp",
  "",
  "The whiteboard's streaming render (exportToSvg with morphdom, so that only new strokes draw on, and a",
  "camera that eases to where it looks) follows the official Excalidraw MCP App, https://github.com/excalidraw/excalidraw-mcp,",
  "by the Excalidraw authors, MIT License as its package.json and README state (the repository has no LICENSE",
  "file; read on 2026-11-12). The comparison tool tools/whiteboard/bar-harness.js (not shipped)",
  "copies its render helpers.",
  "",
  "## Code adapted from Plait",
  "",
  "The whiteboard's tree and mind-map layout (apps/web/lib/whiteboard/tidy-tree.ts, the non-layered tidy tree of",
  "A. van der Ploeg) is copied from Plait, the layout library of the Drawnix whiteboard,",
  "https://github.com/worktile/plait (packages/layouts, commit e0d76b0, read on 2026-11-14), MIT License:",
  "",
  "```",
  "The MIT License",
  "",
  "Copyright (c) 2018 - 2023 Worktile Inc. https://worktile.com",
  "",
  "Permission is hereby granted, free of charge, to any person obtaining a copy",
  "of this software and associated documentation files (the \"Software\"), to deal",
  "in the Software without restriction, including without limitation the rights",
  "to use, copy, modify, merge, publish, distribute, sublicense, and/or sell",
  "copies of the Software, and to permit persons to whom the Software is",
  "furnished to do so, subject to the following conditions:",
  "",
  "The above copyright notice and this permission notice shall be included in",
  "all copies or substantial portions of the Software.",
  "",
  "THE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR",
  "IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,",
  "FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE",
  "AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER",
  "LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,",
  "OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN",
  "THE SOFTWARE.",
  "```",
  "",
  "## Code adapted from diagram-design",
  "",
  "Filow's apps/web/lib/whiteboard/connectors.ts adapts geometry rules by Cathryn Lavery from https://github.com/cathrynlavery/diagram-design (MIT, commit `795eec47fd376e5dda0b9e056a49520060cd2f13`, read on 2026-11-29).",
  "",
  "```",
  fs.readFileSync("apps/desktop/licenses/diagram-design/LICENSE", "utf8").trimEnd(),
  "```",
  "",
  "## Shared identity adapted from bb",
  "",
  fs.readFileSync("apps/desktop/licenses/bb/NOTICE", "utf8").trimEnd(),
  "",
  "```",
  fs.readFileSync("apps/desktop/licenses/bb/LICENSE", "utf8").trimEnd(),
  "```",
  "",
  "## Computer Use loop reference (google-gemini/computer-use-preview)",
  "",
  "Filow's X-14 Gemini Computer Use planner adapter (`apps/desktop/gemini-cu-planner.js`) and",
  "safety confirmation handling (`apps/desktop/action-loop.js`) are written in Filow's own",
  "JavaScript, referencing the interaction loop and `safety_decision` / `safety_acknowledgement`",
  "protocol documented in https://github.com/google-gemini/computer-use-preview",
  "(pinned commit `77c9797e943aad63bbc963b7fd092a9e51c07863`, Copyright 2025 Google LLC,",
  "Apache License 2.0, http://www.apache.org/licenses/LICENSE-2.0).",
  "",
  "## Optional agent-desktop driver",
  "",
  "Filow excludes this driver from the installer. An optional user download awaits a signed, hosted build.",
  "agent-desktop v1.3.1, Vercel Labs, Apache License 2.0. Source and license:",
  "https://github.com/vercel-labs/agent-desktop/tree/b0b7277bea09b770ef9d1fb45aad667bc432cd57",
  "",
  "## npm packages",
  "",
];
for (const c of rows) {
  const ls = (c.licenses || []).map((l) => l.license?.id || l.license?.name || l.expression).filter(Boolean).join(" | ") || "unknown";
  out.push(`### ${c.name} ${c.version}`, "", `License: ${ls}`, "");
  const text = licenseText(c.group ? `${c.group}/${c.name}` : c.name);
  if (text) out.push("```", text, "```", "");
}
fs.writeFileSync("apps/desktop/THIRD_PARTY_NOTICES.md", out.join("\n"));
console.log(`wrote apps/desktop/THIRD_PARTY_NOTICES.md (${rows.length} packages)`);
