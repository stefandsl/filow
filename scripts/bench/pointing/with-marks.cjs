function withMarks(selected) {
  return selected.map((c,i) => {
    const [l,t,r,b] = c.rect.map(n => n/c.scale);
    const shape = ["box","circle","underline"][i%3];
    const points = shape === "box" ? [{x:l,y:t},{x:r,y:b}] : shape === "underline" ?
      [{x:l,y:b},{x:r,y:b}] : Array.from({length:49}, (_,k) => ({
      x:(l+r)/2+(r-l)/2*Math.cos(k*Math.PI/24), y:(t+b)/2+(b-t)/2*Math.sin(k*Math.PI/24) }));
    return {...c,shape,question:i%2 ? "Explain this." : "What is this?",
      stroke:{tool:shape==="box"?"rect":"pen",displayId:1,width:3,points}};
  });
}
module.exports = withMarks;
