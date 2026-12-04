import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSpokenPictures, pictureLanguage, questionHold, sameCapture, settlePicture, startSpokenPicture, STILL_MS, type SpokenPicture } from "./spoken-picture";

const screens = [{ index: 1, width: 512, height: 288, cursor: true }, { index: 2, width: 512, height: 288, cursor: false }];
const shot = { images: ["first", "second"], marked: [], screens,
  displays: screens.map(s => ({ index: s.index, id: s.index, bounds: { x: 0, y: 0, width: 512, height: 288 } })) };
const copy = () => structuredClone(shot);
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

async function start(second = copy(), preview: SpokenPicture = { abort: new AbortController() }, maySee = () => true) {
  const capture = vi.fn(async () => copy()).mockResolvedValueOnce(copy()).mockResolvedValueOnce(second);
  const send = vi.fn(async () => {});
  const started = startSpokenPicture(preview, maySee, async () => true, capture, send);
  return { preview, capture, send, started };
}

it.each(["off", "ineligible", "cancel", "closed", "marked", "ready"])("checks %s before sending the preview", async scenario => {
  const abort = new AbortController();
  let allowed = scenario !== "off";
  const capture = vi.fn(async () => {
    if (scenario === "closed") allowed = false;
    return { ...copy(), userInk: scenario === "marked" };
  });
  const eligible = vi.fn(async () => {
    if (scenario === "cancel") abort.abort();
    return scenario !== "ineligible";
  });
  const send = vi.fn(async () => {});
  const preview: SpokenPicture = { abort };
  const started = startSpokenPicture(preview, () => allowed, eligible, capture, send);
  await vi.advanceTimersByTimeAsync(STILL_MS);
  await started;
  expect(eligible).toHaveBeenCalledTimes(scenario === "off" ? 0 : 1);
  expect(capture).toHaveBeenCalledTimes(scenario === "ready" ? 2 : ["closed", "marked"].includes(scenario) ? 1 : 0);
  expect(send).toHaveBeenCalledTimes(scenario === "ready" ? 1 : 0);
  expect(preview.shot !== undefined).toBe(scenario === "ready");
});

it("waits half a caret period before the second capture", async () => {
  const run = await start();
  await vi.advanceTimersByTimeAsync(STILL_MS - 1);
  expect(run.capture).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(run.capture).toHaveBeenCalledTimes(2);
  expect(run.send).toHaveBeenCalledOnce();
});

it("sends nothing from a screen that moves", async () => {
  const run = await start({ ...copy(), images: ["first", "caret"] });
  await vi.advanceTimersByTimeAsync(STILL_MS);
  await run.started;
  expect(run.capture).toHaveBeenCalledTimes(2);
  expect(run.send).not.toHaveBeenCalled();
  expect(run.preview.shot).toBeUndefined();
});

it.each(["release", "cancel"])("stops at once on %s before the screen is known to be still", async how => {
  const pictures = createSpokenPictures();
  const run = await start(copy(), pictures.begin("talk", true)!);
  await vi.advanceTimersByTimeAsync(STILL_MS - 100);
  if (how === "release") pictures.released(); else pictures.cancel();
  await run.started; // no more time passes
  expect(run.capture).toHaveBeenCalledTimes(1);
  expect(run.send).not.toHaveBeenCalled();
});

it("keeps a still picture at release", async () => {
  const pictures = createSpokenPictures();
  const run = await start(copy(), pictures.begin("talk", true)!);
  await vi.advanceTimersByTimeAsync(STILL_MS);
  pictures.released();
  expect(pictures.current).toBe(run.preview);
  expect(run.preview.abort.signal.aborted).toBe(false);
});

it.each([["talk", true, true], ["talk", false, false], ["handsfree", false, false], ["handsfree", true, false], ["dictate", true, false]])(
  "a %s recording with the key held %s starts a picture: %s", (why, held, starts) => {
    const pictures = createSpokenPictures();
    const earlier = pictures.begin("talk", true)!;
    expect(pictures.begin(why, held) !== null).toBe(starts);
    expect(earlier.abort.signal.aborted).toBe(true);
  });
it("counts only the question key's own press as a hold", () => {
  expect([{ purpose: "talk" }, { purpose: "dictate" }, undefined].map(questionHold)).toEqual([true, false, false]);
});

it("a typed question cancels the picture, and the spoken one keeps it", () => {
  const pictures = createSpokenPictures();
  const early = pictures.begin("talk", true)!;
  pictures.asked(early);
  expect(early.abort.signal.aborted).toBe(false);
  pictures.asked();
  expect(early.abort.signal.aborted).toBe(true);
  expect(pictures.current).toBeNull();
});

it.each(["same", "changed", "unseen"])("drops the picture at the comparison: %s", result => {
  const preview: SpokenPicture = { abort: new AbortController(), shot: copy() };
  settlePicture(preview, result === "unseen" ? undefined : { ...copy(), images: result === "same" ? shot.images : ["first", "other"] });
  expect("shot" in preview).toBe(false);
  expect(preview.abort.signal.aborted).toBe(result !== "same");
});

it.each(["cancel", "a minute"])("drops the picture after %s", async how => {
  const run = await start();
  await vi.advanceTimersByTimeAsync(STILL_MS);
  expect(run.preview.shot).toBeDefined();
  if (how === "cancel") run.preview.abort.abort(); else await vi.advanceTimersByTimeAsync(60_000 - STILL_MS);
  expect(run.preview.shot).toBeUndefined();
  expect(run.preview.abort.signal.aborted).toBe(true);
});

it.each(["same", "pixels", "index", "width", "cursor", "display", "ink", "mark", "none"])("compares captures byte for byte: %s", change => {
  const b = { ...copy(), userInk: change === "ink", marked: change === "mark" ? [{ screen: 1, points: [] }] : [] };
  if (change === "pixels") b.images[1] = "seconD";
  if (change === "index") b.screens[1].index++;
  if (change === "width") b.screens[1].width++;
  if (change === "cursor") b.screens[1].cursor = true;
  if (change === "display") b.displays[1].id++;
  if (change === "none") b.images = [];
  expect(sameCapture(change === "none" ? b : copy(), b)).toBe(change === "same");
});

it("reads in the last question's language, else the interface's, else English", () => {
  expect([pictureLanguage("en", "it"), pictureLanguage(null, "it"), pictureLanguage(null, "de")]).toEqual(["en", "it", "en"]);
});

it("compares the pictures outside the taskbar when their digests were made", () => {
  const shot = (image: string, still?: string[]) => ({ images: [image], screens: [], displays: [], marked: [], ...(still && { still }) });
  expect(sameCapture(shot("clock 10:00", ["a"]), shot("clock 10:01", ["a"]))).toBe(true);
  expect(sameCapture(shot("same", ["a"]), shot("same", ["b"]))).toBe(false);
  expect(sameCapture(shot("same", ["a"]), shot("same"))).toBe(false);
  expect(sameCapture(shot("a"), shot("b"))).toBe(false);
});

it("sends the pixels that were already read when only the taskbar changed", () => {
  const preview: SpokenPicture = { abort: new AbortController(), shot: { ...copy(), images: ["clock 10:00"], still: ["a"] } };
  const fresh = { ...copy(), images: ["clock 10:01"], still: ["a"] };
  settlePicture(preview, fresh);
  expect(fresh.images).toEqual(["clock 10:00"]);
  expect(preview.abort.signal.aborted).toBe(false);
  const changed = { ...copy(), images: ["other"], still: ["b"] };
  const second: SpokenPicture = { abort: new AbortController(), shot: { ...copy(), images: ["clock 10:00"], still: ["a"] } };
  settlePicture(second, changed);
  expect(changed.images).toEqual(["other"]);
});

function polite(opts: { low?: Promise<unknown>; second?: ReturnType<typeof copy>; fail?: "capture" | "send"; eligible?: boolean } = {}) {
  const pictures = createSpokenPictures();
  const order: string[] = [];
  const priority = vi.fn((low: boolean) => { order.push(low ? "low" : "normal"); return low ? opts.low ?? Promise.resolve(2) : Promise.resolve(0); });
  const send = vi.fn(async () => { order.push("send"); if (opts.fail === "send") throw new Error("no"); });
  let shots = 0;
  const capture = vi.fn(async () => { if (opts.fail === "capture") throw new Error("no"); return shots++ ? opts.second ?? copy() : copy(); });
  const started = startSpokenPicture(pictures.begin("talk", true)!, () => true, async () => opts.eligible !== false, capture, send, priority);
  return { pictures, order, send, started };
}

it("lowers the model before the picture is sent, and waits for it", async () => {
  let down!: () => void;
  const run = polite({ low: new Promise<void>(r => { down = r; }) });
  await vi.advanceTimersByTimeAsync(STILL_MS);
  expect(run.order).toEqual(["low"]);
  down();
  await run.started;
  expect(run.order).toEqual(["low", "send"]);
});

it.each(["words", "cancel", "new press", "capture", "send"])("puts the model's priority back once on %s", async how => {
  const run = polite({ fail: how === "capture" || how === "send" ? how : undefined });
  await vi.advanceTimersByTimeAsync(STILL_MS);
  await run.started;
  if (how === "words") run.pictures.speaking!.restore!();
  if (how === "cancel") run.pictures.cancel();
  if (how === "new press") run.pictures.begin("dictate", false);
  expect(run.order.filter(o => o === "normal")).toHaveLength(1);
  run.pictures.released();
  run.pictures.cancel();
  expect(run.order.filter(o => o === "normal")).toHaveLength(1);
});

it("keeps the model low until the words are there on a screen that moves, and leaves it alone when no picture is eligible", async () => {
  const run = polite({ second: { ...copy(), images: ["first", "other"] } });
  await vi.advanceTimersByTimeAsync(STILL_MS);
  await run.started;
  expect(run.order).toEqual(["low"]);
  run.pictures.released();
  expect(run.pictures.current).toBeNull();
  expect(run.order).toEqual(["low"]);
  run.pictures.speaking!.restore!();
  expect(run.order).toEqual(["low", "normal"]);
  const off = polite({ eligible: false });
  await off.started;
  off.pictures.released();
  expect(off.order).toEqual([]);
});

it("a question whose picture was not still keeps its own priority low for the capture; another question gives it back", async () => {
  for (const own of [true, false]) {
    const run = polite({ second: { ...copy(), images: ["first", "other"] } });
    await vi.advanceTimersByTimeAsync(STILL_MS);
    await run.started;
    run.pictures.released();
    const speaking = run.pictures.speaking;
    run.pictures.asked(null, own ? speaking : null);
    expect(run.order).toEqual(own ? ["low"] : ["low", "normal"]);
    speaking!.restore?.();
    expect(run.order).toEqual(["low", "normal"]);
  }
  const still = polite();
  await vi.advanceTimersByTimeAsync(STILL_MS);
  await still.started;
  still.pictures.asked(still.pictures.current, still.pictures.speaking);
  expect(still.pictures.current!.abort.signal.aborted).toBe(false);
  expect(still.order).toEqual(["low", "send"]);
});

it.each(["reject", "absent"])("sends the picture without a helper: %s", async how => {
  const run = polite({ low: how === "reject" ? Promise.reject(new Error("no helper")) : Promise.resolve(undefined) });
  await vi.advanceTimersByTimeAsync(STILL_MS);
  await run.started;
  expect(run.send).toHaveBeenCalledOnce();
});

it("is low after release, with a still picture, and never longer than a minute", async () => {
  const run = polite();
  await vi.advanceTimersByTimeAsync(STILL_MS);
  await run.started;
  run.pictures.released();
  expect(run.order).toEqual(["low", "send"]);
  await vi.advanceTimersByTimeAsync(60_000 - STILL_MS);
  expect(run.order).toEqual(["low", "send", "normal"]);
});

it("a release before the screen is known to be still leaves the model low for the recognizer, and a minute ends it", async () => {
  const run = polite();
  await vi.advanceTimersByTimeAsync(STILL_MS - 100);
  run.pictures.released();
  await run.started;
  expect(run.order).toEqual(["low"]);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(run.order).toEqual(["low", "normal"]);
});

it.each([["at once", 0], ["never", 50]])("an answer waits for the priority %s: %i ms at most", async (how, ms) => {
  const pictures = createSpokenPictures();
  let sent = -1;
  await pictures.normal(); // nothing was lowered
  pictures.begin("talk", true);
  pictures.speaking!.restored = how === "never" ? new Promise(() => {}) : Promise.resolve();
  const started = Date.now();
  void pictures.normal().then(() => { sent = Date.now() - started; });
  await vi.advanceTimersByTimeAsync(Number(ms) ? 49 : 0);
  expect(sent).toBe(ms ? -1 : 0);
  await vi.advanceTimersByTimeAsync(1);
  expect(sent).toBe(ms);
});
