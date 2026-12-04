import { phoneQuestionForModel } from "@filow/core";
import { pointQuestion } from "./pointer";
import type { BuddyAskRequest } from "./providers";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { askOllama, readPicture, type LocalHelper } from "./providers";
import { prepareLocalChat, preparePictureRead, type LocalChatTurn } from "./local-runner";
import { pictureState } from "./picture-state";

const machine = vi.hoisted(() => ({ gpu: false, saver: false }));
vi.mock("@/lib/sysinfo", () => ({
  detectedGpu: async () => ({ ollama: machine.gpu }), powerSaverActive: async () => machine.saver,
}));
const req = { question: "privateQuestion", provider: "local", language: "en", images: ["data:image/jpeg;base64,privatePicture"], screens: [{ index: 1, width: 512, height: 288 }], history: [{ role: "user" as const, text: "privateHistory" }] };
const helper = { model: "lfm3-vl", pictures: true };
function runner(block = false, fail = false, counts: (messages: unknown[]) => object = () => ({})) {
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
      if (block) await new Promise<void>((resolve, reject) => { release = resolve; signal?.addEventListener("abort", () => reject(signal?.reason)); });
    }
    return Response.json({ message: { content: "ok" }, done: true, ...counts(body.messages) });
  }));
  return { chats, signal: () => signal, release: () => release() };
}
async function answer(question: BuddyAskRequest = req) {
  let text = "";
  for await (const part of askOllama(question, undefined, helper)) text += part;
  expect(text).toBe("ok");
}
// The panel warm-up or an earlier answer has read the system prompt of this language.
const prime = () => answer({ ...req, images: ["earlier"] });
const systemReads = (mock: ReturnType<typeof runner>) => mock.chats.filter(chat => chat.messages.length === 1).length;
const pictureReads = (mock: ReturnType<typeof runner>) => mock.chats.filter(chat => !chat.stream && chat.messages.length > 1).length;
const runners = () => (globalThis as typeof globalThis & { filowScreenBatches: Map<string, { batch: number; expires: number; prefix?: object }> }).filowScreenBatches;
beforeEach(() => { runners().clear(); delete pictureState.filowPictureRead; });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); machine.gpu = machine.saver = false; });
it("queues a matching answer with the finished picture messages as an exact prefix", async () => {
  const mock = runner(true);
  await prime();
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
  await prime();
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
  await prime();
  await readPicture(req, new AbortController().signal, helper);
  await answer();
  expect(mock.chats.at(-1)?.messages.at(-1)?.images).toEqual(["privatePicture"]);
});
it.each(["cloud","own","remote","gpu","saver","off","marked"])("skips %s", async reason => {
  const mock = runner();
  await prime();
  mock.chats.length = 0;
  machine.gpu = reason === "gpu";
  machine.saver = reason === "saver";
  const chosen = { ...helper, at: reason === "own" ? { base: "http://localhost", server: {name:"own", id:"own"} } : reason === "remote" ? {base:"http://example.test"} : undefined } as LocalHelper;
  await readPicture({ ...req, sees: reason !== "off", userInk: reason === "marked", provider: reason === "cloud" ? "cloud" : "local" }, new AbortController().signal, chosen);
  expect(mock.chats).toEqual([]);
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
  await prime();
  await readPicture({ ...req, history: request.history }, new AbortController().signal, helper);
  expect(pictureReads(mock)).toBe(1);
  await answer(request);
  expect(mock.chats.at(-1)!.messages).toEqual(original);
  expect(original.at(-1)?.images).toEqual(["privatePicture"]);
});

it("uses a finished picture once", async () => {
  const mock = runner();
  await prime();
  await readPicture(req, new AbortController().signal, helper);
  await answer();
  const split = mock.chats.at(-1)!.messages.length;
  await answer();
  expect(mock.chats.at(-1)!.messages.length).toBe(split - 1);
});

it("does not use a finished picture after its time", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const mock = runner();
  await prime();
  await readPicture(req, new AbortController().signal, helper);
  expect(pictureReads(mock)).toBe(1);
  vi.setSystemTime(Date.now() + 180_001);
  await answer();
  expect(mock.chats.at(-1)!.messages.at(-1)?.images).toEqual(["privatePicture"]);
});

it.each([["it", 0], ["en", 1]])("reads no system prompt for a picture in %s after an English answer", async (language, pictures) => {
  const run = async (early: boolean) => {
    runners().clear();
    const mock = runner();
    await answer({ ...req, language: "it", images: ["earlier"] }); // Italian interface
    await prime();
    if (early) await readPicture({ ...req, language }, new AbortController().signal, helper);
    await answer();
    return mock;
  };
  const today = systemReads(await run(false));
  const mock = await run(true);
  expect(today).toBe(2);
  expect(systemReads(mock)).toBe(today);
  expect(pictureReads(mock)).toBe(pictures);
});

it("starts on no cold or expired runner", async () => {
  const mock = runner();
  const read = () => readPicture(req, new AbortController().signal, helper);
  await read();
  expect(mock.chats).toEqual([]);
  await prime();
  const [entry] = runners().values();
  entry.expires = Date.now() - 1;
  await read();
  entry.expires = Date.now() + 60_000;
  Object.assign(entry.prefix!, { until: Date.now() - 1 });
  await read();
  expect(pictureReads(mock)).toBe(0);
});

it("leaves out a picture that would need another batch and a system refresh", async () => {
  const mock = runner();
  await prime();
  const reads = mock.chats.length;
  await readPicture({ ...req, history: [{ role: "user", text: "row ".repeat(200) }] }, new AbortController().signal, helper);
  expect(mock.chats).toHaveLength(reads);
});

const long: LocalChatTurn = { question: "x".repeat(600), imageCount: 0 };
const certifying = (messages: unknown[]) => ({ prompt_eval_count: messages.length === 1 ? 1000 : 1200, prompt_eval_cached_count: 996, eval_count: 5 });

it.each(["abort", "fail", "complete"])("keeps the runner accounting after a certified turn and a picture that ends with %s", async end => {
  const mock = runner(end === "abort", end === "fail", messages => end === "complete" && JSON.stringify(messages).includes("privatePicture")
    ? { prompt_eval_count: 1600, prompt_eval_cached_count: 996, eval_count: 1 } : certifying(messages));
  await prime();
  const [[at, entry]] = runners();
  expect(entry.prefix).toMatchObject({ needsRefresh: false });
  const before = { ...entry.prefix };
  const reads = systemReads(mock);
  const cancel = new AbortController();
  const reading = readPicture(req, cancel.signal, helper);
  if (end === "abort") {
    await vi.waitFor(() => expect(mock.signal()).toBeDefined());
    cancel.abort();
  }
  await reading;
  expect(pictureReads(mock)).toBe(1);
  if (end === "complete") expect(entry.prefix).toMatchObject({ needsRefresh: true });
  else expect(entry.prefix).toEqual(before);
  const { system } = entry.prefix as { system: string };
  await prepareLocalChat("lfm3-vl", at, { ...long }, system, {}, AbortSignal.timeout(1000));
  expect(systemReads(mock) - reads).toBe(end === "complete" ? 1 : 0);
});

it("gives an unfinished picture to one answer, and the next one aborts it", async () => {
  const mock = runner(true);
  await prime();
  const reading = readPicture(req, new AbortController().signal, helper);
  await vi.waitFor(() => expect(mock.signal()).toBeDefined());
  await answer();
  expect(mock.signal()?.aborted).toBe(false);
  await answer();
  expect(mock.signal()?.aborted).toBe(true);
  expect(mock.chats.at(-1)!.messages.at(-1)?.images).toEqual(["privatePicture"]);
  await reading;
});

const at = "http://localhost:12493";
const prepare = (turn?: LocalChatTurn) => prepareLocalChat("lfm3-vl", at, turn, "shared", {}, AbortSignal.timeout(1000));
it("leaves the accounting to an answer that followed the picture", async () => {
  const fetch = vi.fn(async () => Response.json({ prompt_eval_count: 1000 }));
  vi.stubGlobal("fetch", fetch);
  await prepare();
  const picture = preparePictureRead(at, { question: "picture", imageCount: 0 }, "shared")!;
  const turn: LocalChatTurn = { question: "q", imageCount: 0, followsPicture: true };
  await prepare(turn);
  turn.completed!(1200, 996, 5);
  picture.completed(1600, 996, 1);
  await prepare({ ...long });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("a completed picture that overlapped an earlier answer certifies nothing", async () => {
  const fetch = vi.fn(async () => Response.json({ prompt_eval_count: 1000 }));
  vi.stubGlobal("fetch", fetch);
  await prepare();
  const turn: LocalChatTurn = { question: "q", imageCount: 0 };
  await prepare(turn);
  preparePictureRead(at, { question: "picture", imageCount: 0 }, "shared")!.completed(1200, 996, 1);
  turn.completed!(1200, 996, 5);
  await prepare({ ...long });
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("does not join a system read in progress", async () => {
  let finish!: (response: Response) => void;
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(resolve => { finish = resolve; })));
  const reading = prepare();
  expect(preparePictureRead(at, { question: "picture", imageCount: 0 }, "shared")).toBeUndefined();
  finish(Response.json({ prompt_eval_count: 1000 }));
  await reading;
  expect(preparePictureRead(at, { question: "picture", imageCount: 0 }, "shared")).toBeDefined();
});
