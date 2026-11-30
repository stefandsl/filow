const fs = require("node:fs");
const path = require("node:path");
const cases = require("./marked-cases.cjs");

const input = path.join(process.argv[2], "marked-results.jsonl");
const rows = fs.readFileSync(input, "utf8").trim().split("\n").map(line => JSON.parse(line));
if (rows.length !== 12 * cases.length ||
    new Set(rows.map(r => [r.pass,r.arm,r.id,r.target].join("/"))).size !== rows.length ||
    new Set(rows.map(r => r.digest + r.modelDigest)).size !== 1) throw Error("Incomplete or mixed trial");

function summarize(group) {
  function median(key) {
    const ms = group.map(row => row[key]).sort((a,b) => a-b);
    return Math.round((ms[Math.floor((ms.length-1)/2)]+ms[Math.floor(ms.length/2)])/2);
  }
  return {
    hits: group.filter(r => r.result === "hit").length,
    near: group.filter(r => r.result === "near").length,
    miss: group.filter(r => r.result === "miss").length,
    answers: group.filter(r => r.correct).length,
    total: group.length,
    medianFirstMs: median("firstMs"), medianTotalMs: median("totalMs"),
    centreHits: group.filter(r => r.geometry === "hit").length,
  };
}
for (const arm of ["baseline","full","crop","anchored"]) {
  const group = rows.filter(r => r.arm === arm);
  for (const c of cases) {
    for (let pass=0; pass<3; pass++) {
      if (!group.some(r => r.id === c.id && r.target === c.target && r.pass === pass)) throw Error("Missing case");
    }
  }
  console.log(arm, "overall", summarize(group), "tables", summarize(group.filter(r => r.kind === "table")));
}
