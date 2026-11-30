const {app,nativeImage} = require("electron");
const fs = require("node:fs"), path = require("node:path");
const cases = require("./marked-cases.cjs");
app.whenReady().then(async () => {
  const {picturePlan,markPicture} = await import("../../../apps/desktop/ink/picture.mjs");
  const rows = cases.map(c => {
    const img = nativeImage.createFromPath(path.join(__dirname,"fixtures",c.id+".png"));
    const bounds = {x:0,y:0,width:c.width/c.scale,height:c.height/c.scale};
    return ["baseline","full","crop"].map(arm => {
      const plan = picturePlan([c.stroke],{id:1,bounds},img.getSize(),arm === "crop");
      const picture = arm === "baseline" ? img.resize({width:512,quality:"good"}) : markPicture(img,plan,512,nativeImage);
      return { bounds:plan.bounds, screens:[{index:1,...picture.getSize(),cursor:true}], image:picture.toJPEG(72).toString("base64") };
    });
  });
  fs.writeFileSync(path.join(process.argv[2],"marked-pictures.json"),JSON.stringify(rows),{flag:"wx"});
  app.quit();
}).catch(e => { console.error(e); app.exit(1); });
