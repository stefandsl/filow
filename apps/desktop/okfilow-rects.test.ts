import { it, expect } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { planFlight } from "../web/lib/buddy/pointer-flight";
const { overlayRects } = createRequire(import.meta.url)("./okfilow-rects.js");
it("clips display membership and translates valid rectangles without accepting malformed IPC data", () => {
  const b={x:1920,y:-200,width:1280,height:800};
  expect(overlayRects([{left:2000,top:-100,right:2100,bottom:-80},{left:0,top:0,right:200,bottom:20},{left:NaN,top:0,right:2200,bottom:20}],b)).toEqual([{left:80,top:100,right:180,bottom:120}]);
  expect(overlayRects(null,b)).toEqual([]);
});

it("preload listeners forward the avoidance rectangles and can unsubscribe", async () => {
  const fs=await import("node:fs"), vm=await import("node:vm");
  let bridge: { onDraw: (fn:(...args: unknown[])=>void)=>()=>void };
  const handlers=new Map<string,(...args: unknown[])=>void>();
  vm.runInNewContext(fs.readFileSync(new URL("./okfilow-preload.js",import.meta.url),"utf8"), { process: { env: {} }, require: () => ({ contextBridge:{ exposeInMainWorld: (_:string,b:typeof bridge)=>{bridge=b;} }, ipcRenderer:{ on:(n:string,h:(...args: unknown[])=>void)=>handlers.set(n,h), removeListener:(n:string)=>handlers.delete(n) } }) });
  let args: unknown[]=[]; const off=bridge!.onDraw((...v)=>{args=v;});
  handlers.get("okfilow:draw")!({},["mark"],["avoid"]);
  expect(args).toEqual([["mark"],["avoid"]]); off(); expect(handlers.has("okfilow:draw")).toBe(false);
});

it("passes the mark box through the panel without adding a landing override", () => {
  const panel = readFileSync(new URL("../web/app/okfilow/panel/page.tsx", import.meta.url), "utf8");
  // answerPoints (lib/buddy/answer-place.ts) hands back the mark's box as keepOff; its tests cover that.
  expect(panel).toMatch(/if\s*\(keepOff\)\s*avoid\.unshift\(keepOff\)/);
});

it("lands at the translated corner for mark boxes even if the sender supplies a center override", () => {
  const display = { x: -1280, y: 100, width: 1280, height: 720 };
  const box = { left: -900, right: -820, top: 320, bottom: 350 };
  for (const input of [box, { ...box, estimated: true }]) {
    const rects = overlayRects([input], display);
    expect(rects).toEqual([{ left: 380, right: 460, top: 220, bottom: 250 }]);
    const flight = planFlight(null, { x: 420, y: 235 }, rects, display, 100);
    expect(flight.to).toEqual({ x: 460, y: 250 });
    expect(flight.targetRect).toEqual(rects[0]);
  }
});
