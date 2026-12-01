const cases = require("./fixtures/cases.json");
// Two extra cells in the January views, one CSS row (37 DIP) lower.
const extra = cases.slice(0,2).map(c => ({ ...c, target:"February",
  rect:c.rect.map((n,i) => n + (i%2 ? 37*c.scale : 0)) }));
const selected = [...cases.slice(0,6), ...extra, ...cases.filter((_,i) => i>=6 && i%2===0)];
module.exports = require("./with-marks.cjs")(selected);
