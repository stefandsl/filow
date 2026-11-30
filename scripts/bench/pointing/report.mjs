import fs from "node:fs";
import path from "node:path";
const [out, arm = "baseline"] = process.argv.slice(2);
const read = name => fs.readFileSync(path.join(out, name + ".jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
const rows = read(arm);
const groups = Map.groupBy(rows, r => r.id);
if (groups.size !== 30 || [...groups.values()].some(g => g.length !== 3 || g.some((r, i) => r.pass !== i + 1))) throw Error("Incomplete arm");
const median = arr => {
  const sorted = [...arr].sort((a, b) => a - b);
  const n = sorted.length;
  return (sorted[n - 1 >> 1] + sorted[n >> 1]) / 2;
};
const count = (g, result) => g.filter(r => r.result === result).length;
const unstable = [...groups.values()].filter(g => new Set(g.map(r => r.result)).size > 1).length;
console.log(`# ${arm} | 30 screen pictures, 3 passes\n`);
console.log("Hit / near / miss: " + ["hit", "near", "miss"].map(k => count(rows, k)).join(" / ") + `. Unstable cases: ${unstable}/30.`);
console.log(`Median total prompt tokens: ${median(rows.map(r => r.prompt_eval_count))}. Median prompt read: ${(median(rows.map(r => r.prompt_eval_duration)) / 1e6).toFixed(1)} ms. Median decode: ${(median(rows.map(r => r.eval_duration)) / 1e6).toFixed(1)} ms.\n`);
console.log("Point inside half-open target = hit; outside at most 20 physical pixels (Euclidean distance) = near; absent or farther = miss. Direct arms score the first parsed POINT. Landing replays also score mark-only answers. Instability is a change of class. dy is signed relative to the center of the target, positive below.\n");
console.log("Pass bar: keep only an improvement with no fewer hits and no more unstable cases than baseline. A picture-size change must also reduce median total prompt tokens by at least 30%. Compare each arm independently.\n");
console.log(`Model digest: ${rows[0].modelDigest}. Manifest: ${rows[0].manifest}. Encoded pictures: ${rows[0].pictures}.\n`);
console.log("| ID | Target | Results (three passes) | dy, physical px | Prompt tokens | Read ms | Decode ms |\n|---|---|---|---|---|---|---|");
for (const [id, g] of groups) {
  const list = fn => g.map(fn).join(" / ");
  console.log(`| ${id} | ${g[0].target} | ${list(r => r.result)} | ${list(r => r.dy?.toFixed(1) ?? "absent")} | ${list(r => r.prompt_eval_count)} | ${list(r => Math.round(r.prompt_eval_duration / 1e6))} | ${list(r => Math.round(r.eval_duration / 1e6))} |`);
}
