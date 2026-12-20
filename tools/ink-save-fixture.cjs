// Run by ink-electron.test.ts with an isolated profile and Pictures directory.
const { app, BrowserWindow, ipcMain, nativeImage } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { savePicture, withoutPictureWindows } = require("../apps/desktop/ink/save");
const { labels } = require("../apps/desktop/ink/controller");

const dir = process.argv[2];
app.setPath("userData", path.join(dir, "profile"));
app.commandLine.appendSwitch("disable-background-networking");
app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const ink = path.resolve(__dirname, "../apps/desktop/ink");
  const win = new BrowserWindow({ show:false, transparent:true, backgroundColor:"#00000000", frame:false, webPreferences:{
    offscreen:true, preload:path.join(ink, "preload.js"), backgroundThrottling:false,
  } });
  const wc = win.webContents;
  await win.loadURL("about:blank");
  wc.debugger.attach("1.3");
  const device = (method, params) => wc.debugger.sendCommand(method, params);
  const size = { width:1920, height:1080 };
  const display = { id:2, scaleFactor:1.5, bounds:{ x:-1280, y:-80, width:1280, height:720 } };
  await device("Emulation.setDeviceMetricsOverride", { width:1280, height:720, deviceScaleFactor:1.5, mobile:false });
  const dict = JSON.parse(await fs.readFile(path.join(dir, "labels.json"), "utf8"));
  const pill = { left:382, right:898, top:10, bottom:42 };
  const panel = { left:892, top:192, right:1272, bottom:712 };
  const mounted = new Promise(resolve => ipcMain.on("ink:control", (_, action) => {
    if (action === "ready") wc.send("ink:init", { display, hidden:true, keep:false,
      labels:Object.fromEntries(labels.map(k => [k, dict["menu.ink."+k]])) });
    if (action === "mounted") resolve();
  }));
  await win.loadFile(path.join(ink, "index.html"));
  await mounted;
  await device("Emulation.setTouchEmulationEnabled", { enabled:true, maxTouchPoints:3 });
  wc.send("ink:obstacles", [pill, panel]);
  wc.send("ink:active", true);
  await wc.executeJavaScript(`new Promise(resolve => {
    const bar = document.querySelector("section");
    if (!bar.hidden) return resolve();
    const observer = new MutationObserver(() => { observer.disconnect(); resolve(); });
    observer.observe(bar, { attributes:true, attributeFilter:["hidden"] });
  })`);
  const measure = () => wc.executeJavaScript(`({
    viewport:[innerWidth,innerHeight], bar:document.querySelector("section").getBoundingClientRect().toJSON(),
    heights:[...document.querySelectorAll("button")].map(b=>b.getBoundingClientRect().height)
  })`);
  function checkPlacement({ viewport, bar, heights }, width, height, obstacles) {
    assert.deepEqual(viewport, [width,height]);
    assert.equal(heights.length,20);
    assert.ok(Math.min(...heights)>=40);
    assert.ok(bar.left>=0 && bar.top>=0 && bar.right<=width && bar.bottom<=height);
    for (const r of obstacles) {
      assert.ok(bar.right<=r.left || bar.left>=r.right || bar.bottom<=r.top || bar.top>=r.bottom);
    }
  }
  const geometry = await measure();
  checkPlacement(geometry,1280,720,[pill,panel]);
  for (const [type,x,buttons] of [["mousePressed",700,1],["mouseMoved",750,1],["mouseReleased",750,0]]) {
    await device("Input.dispatchMouseEvent", { type, x, y:400, button:"left", buttons, clickCount:1 });
  }
  const screenImage = (dimensions, bgra) => nativeImage.createFromBitmap(
    Buffer.alloc(dimensions.width*dimensions.height*4, Buffer.from(bgra)), dimensions);
  const other = { display_id:"1", thumbnail:screenImage({width:1280,height:720}, [255,255,255,255]) };
  for (const black of [false,true]) {
    const background = black ? [0,0,0,255] : [80,100,40,255];
    const pictures = path.join(dir, black ? "black" : "colour");
    await fs.mkdir(pictures);
    // Exercise the toolbar's pointer handler and sandboxed IPC before reading the display.
    const saveRequest = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("Toolbar click did not request a save")), 2000);
      ipcMain.once("ink:control", (_, action) => { clearTimeout(timer); resolve(action); });
    });
    const button = await wc.executeJavaScript(`(() => {
      const r = [...document.querySelectorAll("button")].find(b => b.textContent === ${JSON.stringify(dict["menu.ink.save"])}).getBoundingClientRect();
      return {x:r.x+r.width/2, y:r.y+r.height/2};
    })()`);
    for (const [type,buttons] of [["mousePressed",1],["mouseReleased",0]]) {
      await device("Input.dispatchMouseEvent", { type, ...button, button:"left", buttons, clickCount:1 });
    }
    assert.equal(await saveRequest, "save");
    const status = await savePicture({ display, nativeImage, allowed:()=>true, onlyDisplay:()=>false,
      pictures:()=>pictures, snapshot:()=>wc.executeJavaScript("window.snapshotInk(true)"),
      logLine:line=>assert.match(line, /^ink: save tries=1 totalMs=\d+ toolbarAbsent=true$/),
      withWindows:(capture, stats)=>withoutPictureWindows({ inkWindow:win, windows:[], display, setCapturing:()=>{} }, capture, stats),
      sources:async requested => {
        assert.deepEqual(requested,size);
        // Model a capturer which sees the painted window even when protection is on.
        const { composeInk } = await import("../apps/desktop/ink/picture.mjs");
        const layer = (await wc.capturePage()).resize(size);
        assert.ok(layer.toBitmap().every(byte => byte === 0), "All ink window pixels must be transparent");
        const { image } = composeInk(screenImage(size, background), layer, size, nativeImage);
        return [other,{display_id:"2",thumbnail:image}];
      },
    });
    const files = await fs.readdir(path.join(pictures,"Filow"));
    assert.equal(files.length,1);
    const picture = nativeImage.createFromBuffer(await fs.readFile(path.join(pictures,"Filow",files[0])));
    assert.deepEqual(picture.getSize(),size);
    const pixels = picture.toBitmap();
    const pixel = (x,y) => {
      const i = 4*(Math.floor(y*1.5)*size.width+Math.floor(x*1.5));
      return [...pixels.subarray(i,i+4)];
    };
    assert.deepEqual(pixel(725,400),[70,53,231,255]);
    const {bar} = geometry;
    const left = Math.floor(bar.left*1.5), right = Math.ceil(bar.right*1.5);
    const row = Buffer.alloc((right-left)*4, Buffer.from(background));
    for (let y=Math.floor(bar.top*1.5); y<Math.ceil(bar.bottom*1.5); y++) {
      const start = 4*(y*size.width+left);
      assert.ok(pixels.subarray(start,start+row.length).equals(row), "Toolbar area must show only the display");
    }
    assert.equal(status,black ? "savedBlack" : "saved");
    assert.equal(await wc.executeJavaScript('document.documentElement.classList.contains("saving-picture")'), false);
    // Not captureBeyondViewport: it makes the window 1x1 for a moment, and the toolbar moves away with it.
    const screenshot = await device("Page.captureScreenshot", {format:"png",
      clip:{x:0, y:0, width:display.bounds.width, height:display.bounds.height, scale:1}});
    const frame = nativeImage.createFromBuffer(Buffer.from(screenshot.data,"base64"));
    assert.deepEqual(frame.getSize(), size);
    const restored = frame.toBitmap();
    const restoredPixel = (x,y) => {
      const i = 4*(Math.floor(y*1.5)*size.width+Math.floor(x*1.5));
      return [...restored.subarray(i,i+4)];
    };
    assert.deepEqual(restoredPixel(bar.x + bar.width/2,bar.y + 3), [50,38,34,255]);
    assert.deepEqual(restoredPixel(725,400), [70,53,231,255]);
    wc.send("ink:notice", status);
    const notice = () => wc.executeJavaScript(`(() => {
      const hint = document.querySelector("#save-notice"), box = hint.getBoundingClientRect();
      return { text:hint.innerText, readable:hint.checkVisibility({opacityProperty:true}) && box.width > 0 && box.top >= 0 &&
        box.right <= innerWidth && box.bottom <= innerHeight && getComputedStyle(hint).color === "rgb(20, 24, 49)" };
    })()`);
    if (!black) await new Promise(resolve => setTimeout(resolve, 5100));
    const message = await notice();
    assert.equal(message.text, dict["menu.ink."+status]);
    assert.ok(message.text.includes("Filow") && message.readable);
    assert.deepEqual((await measure()).bar, geometry.bar, "Notice must leave the toolbar in place");
  }
  await device("Input.dispatchMouseEvent", { type:"mouseMoved", x:810, y:410 });
  // A 1280x720 monitor at 150% exposes only 853x480 DIPs.
  const compact = [{ left:169, top:10, right:684, bottom:42 }, { left:465, top:0, right:845, bottom:440 }];
  await device("Emulation.setDeviceMetricsOverride", { width:853, height:480, deviceScaleFactor:1.5, mobile:false });
  wc.send("ink:obstacles", compact);
  await wc.executeJavaScript(`new Promise(resolve => {
    const bar = document.querySelector("section");
    const ready = () => bar.offsetWidth <= 441;
    if (ready()) return resolve();
    const observer = new ResizeObserver(() => {
      if (ready()) { observer.disconnect(); resolve(); }
    });
    observer.observe(bar);
  })`);
  checkPlacement(await measure(),853,480,compact);
  console.log("Verified saved pixels and touch placement");
}).then(()=>app.exit(0), error=>{console.error(error);app.exit(1);});
