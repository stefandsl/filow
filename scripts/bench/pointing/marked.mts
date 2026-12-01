import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { markAnchor } from "../../../apps/desktop/ink/picture.mjs";
import originalCases from "./marked-cases.cjs";
import heldoutCases from "./heldout-marked.cjs";
import { score } from "./score.mts";
import { withScreenNote, buddySystemPrompt, parseBuddyAnswer, pointToDisplay } from "../../../apps/web/lib/buddy/prompt";
import { pictureLocatorQuestion, markedPictureQuestion, markedPictureSystem } from "../../../apps/web/lib/buddy/local-target-prompt";
import { localRunnerOptions } from "../../../apps/web/lib/buddy/local-runner";
import datePrompt from "../../../apps/desktop/prompt-date.js";

const dir = process.argv[2], base = "http://127.0.0.1:11434", model = "lfm3-vl";
const heldout = process.argv[3] === "heldout";
const cases = heldout ? heldoutCases : originalCases;
const arms = heldout ? ["baseline","anchored"] : ["baseline","full","crop","anchored"];
const input = fs.readFileSync(path.join(dir,"marked-pictures.json"));
const digest = createHash("sha256").update(input).digest("hex");
if (heldout && digest !== "f230a84864e6d9adbe256d5be48fdebde26554fa3cd762c3b6c58c643cfef9d8") {
  throw Error("Encoded held-out pictures differ from the frozen trial");
}
const pictures = JSON.parse(input.toString());
const tags = await (await fetch(base+"/api/tags")).json();
const modelDigest = tags.models.find((m:{name:string}) => m.name === model+":latest")?.digest;
if (!modelDigest) throw Error("Local model missing");
const results = fs.openSync(path.join(dir,"marked-results.jsonl"),"wx");
try {
  for (let pass=0; pass<3; pass++) {
    for (let armOffset=0; armOffset<arms.length; armOffset++) {
      for (const [i,c] of cases.entries()) {

        const armIndex = (i + armOffset + pass) % arms.length;
        const arm = arms[armIndex];
        const { screens,image,bounds } = pictures[i][arm === "anchored" ? 2 : armIndex];
        // Preserve the original point request for the two historical marked arms.
        let question = withScreenNote(c.question,true,"en")
          + "\nThe user is asking about the area marked in magenta. Identify it briefly and point to it with [POINT:x,y:label:screenN].";
        if (arm === "baseline") question = pictureLocatorQuestion("Where is the "+c.target+"?");
        if (arm === "anchored") question = markedPictureQuestion(c.question);
        const system = datePrompt.withLocalDate(arm === "anchored" ? markedPictureSystem("en") : buddySystemPrompt(screens,"en",{pictures:true}),new Date(2026,10,30));
        const body = JSON.stringify({ model,stream:true,think:false,keep_alive:"30m",
          options:{...localRunnerOptions(model,base),temperature:.3,num_predict:1500},
          messages:[{role:"system",content:system},{role:"user",content:question,images:[image]}] });
        const start = performance.now();
        const res = await fetch(base+"/api/chat",{method:"POST",body,redirect:"error",signal:AbortSignal.timeout(180000)});
        if (!res.ok || !res.body) throw Error("Ollama "+res.status);
        let raw="", firstMs, done=false;
        for await (const line of createInterface({input:Readable.from(res.body)})) {
          const chunk=JSON.parse(line);
          if (chunk.error) throw Error("Ollama stream failed");
          if (chunk.message?.content) { firstMs ??= performance.now()-start; raw+=chunk.message.content; }
          done=chunk.done;
        }
        if (!done || firstMs===undefined) throw Error("Incomplete answer");
        const parsed=parseBuddyAnswer(raw,screens), point=parsed.points[0];
        const dip=arm === "anchored" ? markAnchor(c.stroke,{x:0,y:0,width:c.width/c.scale,height:c.height/c.scale}) : point && pointToDisplay(point,bounds);
        const px=dip && {x:dip.x*c.scale,y:dip.y*c.scale};
        const aliases:Record<string,string[]>={"Display name":["terry"],Department:["operations"],"Time zone":["utc"]};
        const correct=[c.target,...aliases[c.target]??[]].some(s=>parsed.text.toLowerCase().includes(s.toLowerCase()));
        fs.writeSync(results,JSON.stringify({pass,arm,id:c.id,target:c.target,shape:c.shape,kind:c.kind,
          firstMs,totalMs:performance.now()-start,geometry:score({x:(bounds.x+bounds.width/2)*c.scale,y:(bounds.y+bounds.height/2)*c.scale},c.rect).result,correct,spoken:parsed.text,...score(px,c.rect),modelDigest,digest})+"\n");
      }
    }
  }
} finally { fs.closeSync(results); }
