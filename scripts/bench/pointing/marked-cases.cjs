const cases = require("./fixtures/cases.json");
// Two extra cells in the January views, one CSS row (37 DIP) lower.
const extra = cases.slice(0,2).map(c => ({ ...c, target:"February",
  rect:c.rect.map((n,i) => n + (i%2 ? 37*c.scale : 0)) }));
const selected = [...cases.slice(0,6), ...extra, ...cases.filter((_,i) => i>=6 && i%2===0)];
module.exports = selected.map((c,i) => {
  const [l,t,r,b] = c.rect.map(n => n/c.scale);
  const shape = ["box","circle","underline"][i%3];
  const points = shape === "box" ? [{x:l,y:t},{x:r,y:b}] : shape === "underline" ?
    [{x:l,y:b},{x:r,y:b}] : Array.from({length:49}, (_,k) => ({
      x:(l+r)/2+(r-l)/2*Math.cos(k*Math.PI/24), y:(t+b)/2+(b-t)/2*Math.sin(k*Math.PI/24) }));
  return {...c,shape,question:i%2 ? "Explain this." : "What is this?",
    stroke:{tool:shape==="box"?"rect":"pen",displayId:1,width:3,points}};
});
