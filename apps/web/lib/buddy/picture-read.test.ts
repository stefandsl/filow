import { phoneQuestionForModel } from "@filow/core";
import { pointQuestion } from "./pointer";
import type { BuddyAskRequest } from "./providers";
import { afterEach, expect, it, vi } from "vitest";
import { askOllama, readPicture, type LocalHelper } from "./providers";
import { sameCapture, sameTiles } from "./picture-compare";

const machine = vi.hoisted(() => ({ gpu: false, saver: false }));
vi.mock("@/lib/sysinfo", () => ({
  detectedGpu: async () => ({ ollama: machine.gpu }), powerSaverActive: async () => machine.saver,
}));
const req = { question: "privateQuestion", provider: "local", language: "en", images: ["data:image/jpeg;base64,privatePicture"], screens: [{ index: 1, width: 512, height: 288 }], history: [{ role: "user" as const, text: "privateHistory" }] };
const helper = { model: "lfm3-vl", pictures: true };
function runner(block = false, fail = false) {
  type Chat = { messages: {content: string; images?: string[]}[]; stream: boolean; options: {num_batch: number; num_predict: number} };
  const chats: Chat[] = [];
  let signal: AbortSignal | undefined;
  let release = () => {};
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (String(url).endsWith("/api/version")) return Response.json({ version: "0.40.18" });
    const body = JSON.parse(init.body);
    chats.push(body);
    if (!body.stream && body.messages.length > 1) {
      signal = init.signal;
      if (fail) throw new Error("unavailable");
      if (block) await new Promise<void>(resolve => { release = resolve; signal?.addEventListener("abort", resolve.bind(null, undefined)); });
    }
    return Response.json({ message: { content: "ok" }, done: true });
  }));
  return { chats, signal: () => signal, release: () => release() };
}
async function answer(question: BuddyAskRequest = req) {
  let text = "";
  for await (const part of askOllama(question, undefined, helper)) text += part;
  expect(text).toBe("ok");
}
afterEach(() => { vi.unstubAllGlobals(); machine.gpu = machine.saver = false; });
it("queues a matching answer with the finished picture messages as an exact prefix", async () => {
  const mock = runner(true);
  const logs = vi.fn();
  vi.stubGlobal("__filowPerfLog", logs);
  const reading = readPicture(req, new AbortController().signal, helper);
  await vi.waitFor(() => expect(mock.signal()).toBeDefined());
  await answer({ ...req, question: req.question.repeat(80), memory: ["privateFact"] });
  expect(mock.signal()?.aborted).toBe(false);
  mock.release();
  await reading;
  const [picture, final] = mock.chats.slice(-2);
  expect(picture.options.num_predict).toBe(1);
  expect(picture.stream).toBe(false);
  expect(picture.options.num_batch).toBe(final.options.num_batch);
  expect(picture.messages.at(-1)?.images).toEqual(["privatePicture"]);
  expect(JSON.stringify(final.messages.slice(0, -1))).toBe(JSON.stringify(picture.messages));
  expect(final.messages.at(-1)?.content).toContain(req.question);
  expect(final.messages.at(-1)?.content).toContain("privateFact");
  expect(JSON.stringify(picture.messages)).not.toContain("privateFact");
  expect(logs.mock.calls.map(([line]) => line)).toEqual(expect.arrayContaining([
    expect.stringMatching(/local dispatch .*kind=picture/), expect.stringMatching(/local read .*kind=picture/),
  ]));
  expect(JSON.stringify(logs.mock.calls)).not.toMatch(/privateQuestion|privateHistory|privatePicture/);
});
it.each(["replace", "mismatch", "cancel"])("aborts the actual picture fetch on %s", async reason => {
  const mock = runner(true);
  const cancel = new AbortController();
  const reading = readPicture(req, cancel.signal, helper);
  await vi.waitFor(() => expect(mock.signal()).toBeDefined());
  const first = mock.signal();
  if (reason === "cancel") cancel.abort();
  if (reason === "replace") {
    const next = new AbortController();
    const replacing = readPicture(req, next.signal, helper);
    next.abort();
    await replacing;
  }
  if (reason === "mismatch") {
    await answer({ ...req, images: ["changed"] });
    expect(mock.chats.at(-1)?.messages.at(-1)?.images).toEqual(["changed"]);
  }
  expect(first?.aborted).toBe(true);
  await reading;
});
it("answers after a failed picture read", async () => {
  const mock = runner(false, true);
  await readPicture(req, new AbortController().signal, helper);
  await answer();
  expect(mock.chats.at(-1)?.messages.at(-1)?.images).toEqual(["privatePicture"]);
});
it.each(["cloud","own","remote","gpu","saver","off","marked"])("skips %s", async reason => {
  const mock = runner();
  machine.gpu = reason === "gpu";
  machine.saver = reason === "saver";
  const chosen = { ...helper, at: reason === "own" ? { base: "http://localhost", server: {name:"own", id:"own"} } : reason === "remote" ? {base:"http://example.test"} : undefined } as LocalHelper;
  await readPicture({ ...req, sees: reason !== "off", userInk: reason === "marked", provider: reason === "cloud" ? "cloud" : "local" }, new AbortController().signal, chosen);
  expect(mock.chats).toEqual([]);
});
it.each(["caret","digit","menu"])("compares changed pixels in tiles: %s", shape => {
  const before = new Uint8ClampedArray(64 * 32 * 4);
  const after = before.slice();
  for (let y = 9; y < 22; y++) for (let x = 15; x < (shape === "caret" ? 16 : shape === "digit" ? 21 : 47); x++) {
    if (shape !== "digit" || y === 9 || y === 15 || x === 20) after.fill(230, (y*64+x)*4, (y*64+x)*4+3);
  }
  expect(sameTiles(before, after, 64, 32)).toBe(shape === "caret");
});

it.each([
  { question: pointQuestion("icon") },
  { question: phoneQuestionForModel("what is this?") },
  { question: "Where is Export?", history: [] },
  { knownTarget: true },
  { userInk: true },
])("preserves the original answer messages for an ineligible turn", async override => {
  const mock = runner();
  const request = { ...req, ...override };
  await answer(request);
  const original = mock.chats.at(-1)!.messages;
  await readPicture({ ...req, history: request.history }, new AbortController().signal, helper);
  await answer(request);
  expect(mock.chats.at(-1)!.messages).toEqual(original);
  expect(original.at(-1)?.images).toEqual(["privatePicture"]);
});

it.each(["same", "pixels", "index", "width", "cursor", "display"])("checks every display: %s", async change => {
  const screens = [{ index: 1, width: 32, height: 32, cursor: true }, { index: 2, width: 32, height: 32, cursor: false }];
  const a = { images: ["first", "second"], screens, marked: [], displays: screens.map(s => ({ index: s.index, id: s.index,
    bounds: { x: 0, y: 0, width: 32, height: 32 } })) };
  const b = structuredClone(a);
  b.images[1] = "recaptured";
  if (change === "index") b.screens[1].index++;
  if (change === "width") b.screens[1].width++;
  if (change === "cursor") b.screens[1].cursor = true;
  if (change === "display") b.displays[1].id++;
  const decode = async (url: string) => {
    const data = new Uint8ClampedArray(32*32*4);
    if (url === "recaptured" && change === "pixels") data.fill(255, 0, 120);
    return { data, width:32, height:32 } as ImageData;
  };
  expect(await sameCapture(a, b, decode)).toBe(change === "same");
});

it.each(["caret", "digit", "menu"])("compares JPEG captures of a %s across a tile boundary", async shape => {
  const { default: sharp } = await import("sharp");
  const width = 64, height = 32;
  const before = Buffer.alloc(width * height * 3, 240);
  const after = Buffer.from(before);
  for (let y = 11; y < 22; y++) {
    for (let x = 15; x < (shape === "caret" ? 16 : shape === "digit" ? 21 : 47); x++) {
      if (shape !== "digit" || y === 11 || y === 16 || x === 20) after.fill(25, (y * width + x) * 3, (y * width + x + 1) * 3);
    }
  }
  async function decoded(raw: Buffer) {
    const jpeg = await sharp(raw, { raw: { width, height, channels: 3 } }).jpeg({ quality: 72 }).toBuffer();
    return new Uint8ClampedArray(await sharp(jpeg).ensureAlpha().raw().toBuffer());
  }
  expect(sameTiles(await decoded(before), await decoded(after), width, height)).toBe(shape === "caret");
});
