import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { pointQuestion } from "./pointer";
import { askBuddy, askOllama, readHistory, readPicture, type BuddyAskRequest, type LocalHelper } from "./providers";
import { cancelPictureRead, pictureState } from "./picture-state";
import { localJson } from "@/lib/whiteboard/local";

const machine = vi.hoisted(() => ({ gpu: false, saver: false }));
vi.mock("@/lib/sysinfo", () => ({
  detectedGpu: async () => ({ ollama: machine.gpu }), powerSaverActive: async () => machine.saver,
}));
type Message = { role: string; content: string; images?: string[] };
type Chat = { messages: Message[]; stream: boolean; format?: unknown; options: { num_batch: number; num_predict: number } };
const helper = { model: "lfm3-vl", pictures: true };
const turns = (count: number) => Array.from({ length: count }, (_, i) => [
  { role: "user" as const, text: `privateHistory ${i}` }, { role: "assistant" as const, text: `[APP_WORDS:en]answer ${i}` }]).flat();
const base: BuddyAskRequest = { question: "privateQuestion", provider: "local", language: "en", images: ["data:image/jpeg;base64,privatePicture"],
  screens: [{ index: 1, width: 512, height: 288, cursor: true }], history: turns(1) };
const idle = (history = base.history): BuddyAskRequest => ({ ...base, question: "", images: [], history });
const runners = () => (globalThis as typeof globalThis & { filowScreenBatches: Map<string, { batch: number; expires: number; prefix?: { needsRefresh: boolean; history?: string } }> }).filowScreenBatches;

/** An Ollama that can hold a request: `hold` picks the ones that wait for release(). */
function ollama(hold: (chat: Chat) => boolean = () => false, counts: (chat: Chat) => object = () => ({})) {
  const chats: Chat[] = [];
  const held: { chat: Chat; signal: AbortSignal; release: () => void }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (String(url).endsWith("/api/version")) return Response.json({ version: "0.40.18" });
    const chat = JSON.parse(init.body) as Chat;
    chats.push(chat);
    if (hold(chat)) await new Promise<void>((release, reject) => {
      held.push({ chat, signal: init.signal, release });
      init.signal.addEventListener("abort", () => reject(init.signal.reason));
    });
    return Response.json({ message: { content: chat.format ? "{}" : "ok" }, done: true, ...counts(chat) });
  }));
  return { chats, held };
}
const never = () => new AbortController().signal;
const read = (req: BuddyAskRequest, chosen: LocalHelper = helper, signal = never()) => readHistory(req, signal, chosen);
async function answer(req: BuddyAskRequest = base) { for await (const _ of askOllama(req, undefined, helper)) { /* text */ } }
/** The second request of an answer that pointed at nothing: it takes the system checkpoint away. */
const ground = () => answer({ ...base, question: pointQuestion("icon"), history: [] });
const isHistory = (chat: Chat) => !chat.stream && !chat.format && chat.messages.length > 1 && !chat.messages.some(m => m.images);
const isSystem = (chat: Chat) => chat.messages.length === 1;
const isPicture = (chat: Chat) => !chat.stream && chat.messages.some(m => m.images);
const count = (mock: { chats: Chat[] }, kind: (chat: Chat) => boolean) => mock.chats.filter(kind).length;

beforeEach(() => { runners().clear(); cancelPictureRead(); });
afterEach(() => { vi.unstubAllGlobals(); machine.gpu = machine.saver = false; });

it.each([0, 1, 3, 7])("reads exactly what the next question starts with, after %i turns and a grounding request", async n => {
  const mock = ollama();
  await answer({ ...base, history: turns(Math.max(0, n - 1)) });
  await ground();
  mock.chats.length = 0;
  await read(idle(turns(n)));
  const last = mock.chats.at(-1)!;
  expect(last).toMatchObject({ stream: false, options: { num_predict: 1 } });
  expect(last.messages).toHaveLength(1 + Math.min(6, n * 2));
  mock.chats.length = 0;
  await readPicture({ ...base, history: turns(n) }, never(), helper);
  await answer({ ...base, history: turns(n) });
  const [picture, final] = mock.chats;
  expect(isPicture(picture)).toBe(true);
  for (const chat of [picture, final]) expect(JSON.stringify(chat.messages.slice(0, last.messages.length))).toBe(JSON.stringify(last.messages));
});

it("lets the next early picture start after a grounding request, with no system read then", async () => {
  const long = [{ role: "user" as const, text: "row ".repeat(200) }, { role: "assistant" as const, text: "yes" }];
  const press = async (early: boolean) => {
    runners().clear();
    const mock = ollama();
    await answer();
    await ground();
    if (early) await read(idle(long));
    mock.chats.length = 0;
    await readPicture({ ...base, history: long }, never(), helper);
    await answer({ ...base, history: long });
    return mock;
  };
  const before = await press(false);
  expect(count(before, isPicture)).toBe(0);
  const after = await press(true);
  expect(count(after, isPicture)).toBe(1);
  expect(count(after, isSystem)).toBe(0);
});

it("keeps the history when the picture is dropped, and never a second time", async () => {
  const long = [{ role: "user" as const, text: "row ".repeat(200) }];
  const mock = ollama();
  await answer();
  await read(idle(long));
  mock.chats.length = 0;
  await answer({ ...base, history: long, images: ["changed"] });
  expect(count(mock, isSystem)).toBe(0);
  await answer({ ...base, history: long, images: ["again"] });
  expect(count(mock, isSystem)).toBe(1);
});

it.each([512, 1024])("uses the loaded batch of %i and reads nothing on a cold runner", async batch => {
  const mock = ollama();
  await read(idle());
  expect(mock.chats).toEqual([]);
  await answer();
  const [entry] = runners().values();
  entry.batch = batch;
  mock.chats.length = 0;
  await read(idle(turns(batch === 512 ? 3 : 1)));
  expect(mock.chats.length).toBeGreaterThan(0);
  expect(new Set(mock.chats.map(chat => chat.options.num_batch))).toEqual(new Set([batch]));
  expect(entry.batch).toBe(batch);
  entry.expires = Date.now() - 1;
  mock.chats.length = 0;
  await read(idle());
  expect(mock.chats).toEqual([]);
});

it("reads the system prompt only when its checkpoint is gone or uncertain", async () => {
  const mock = ollama(undefined, chat => ({ prompt_eval_count: isSystem(chat) ? 1000 : 1200, prompt_eval_cached_count: 996, eval_count: 5 }));
  await answer();
  mock.chats.length = 0;
  await read(idle());
  expect(count(mock, isSystem)).toBe(0);
  await ground();
  await read(idle());
  expect(count(mock, isSystem)).toBe(1);
});

it("reads the system prompt again after an answer that could have displaced it", async () => {
  const mock = ollama();
  await answer();
  mock.chats.length = 0;
  await read(idle());
  expect(mock.chats.map(chat => isSystem(chat) ? "system" : "history")).toEqual(["system", "history"]);
});

it.each(["cloud", "own", "remote", "gpu", "saver", "off", "text", "large"])("skips %s", async reason => {
  const mock = ollama();
  await answer();
  mock.chats.length = 0;
  machine.gpu = reason === "gpu";
  machine.saver = reason === "saver";
  await read({ ...idle(), sees: reason !== "off", provider: reason === "cloud" ? "cloud" : "local" }, {
    model: reason === "large" ? "qwen3-vl:8b" : "lfm3-vl", pictures: reason !== "text",
    at: reason === "own" ? { base: "http://localhost", server: { name: "own", id: "own" } } : reason === "remote" ? { base: "http://example.test" } : undefined,
  } as LocalHelper);
  expect(mock.chats).toEqual([]);
});

it("an aborted picture behind the history read leaves the system checkpoint uncertain", async () => {
  const mock = ollama(chat => isHistory(chat) || isPicture(chat), chat => ({ prompt_eval_count: isSystem(chat) ? 1000 : 1200, prompt_eval_cached_count: 996, eval_count: 5 }));
  await answer();
  const [entry] = runners().values();
  expect(entry.prefix?.needsRefresh).toBe(false);
  const reading = read(idle());
  await vi.waitFor(() => expect(mock.held).toHaveLength(1));
  const cancel = new AbortController();
  const picture = readPicture(base, cancel.signal, helper);
  await vi.waitFor(() => expect(mock.held).toHaveLength(2));
  mock.held[0].release();
  await reading;
  cancel.abort();
  await picture;
  expect(entry.prefix?.needsRefresh).toBe(true);
});

it.each(["abort", "late abort", "answer", "picture", "other language"])("a system read that ends with %s leaves no false prefix or history", async how => {
  let primed = false, pictureFails = false;
  const mock = ollama(chat => primed && isSystem(chat), chat => pictureFails && isPicture(chat) ? { done: false } : {});
  await answer();
  await ground();
  primed = true;
  const abort = new AbortController();
  const reading = read(idle(), helper, abort.signal);
  await vi.waitFor(() => expect(mock.held).toHaveLength(1));
  const [entry] = runners().values();
  if (how === "late abort") mock.held[0].release();
  if (how.endsWith("abort")) abort.abort();
  if (how === "answer") await answer();
  if (how === "other language") await answer({ ...base, language: "it" });
  // (a picture queued behind the system read fails: the history it followed was never read)
  if (how === "picture") { pictureFails = true; await readPicture(base, never(), helper); pictureFails = false; }
  if (how === "answer") expect(entry.prefix?.history).toBeUndefined();
  mock.held[0].release();
  await reading;
  expect(entry.prefix?.history).toBeUndefined();
  if (how.endsWith("abort") || how === "other language") expect(entry.prefix).toBeUndefined();
  expect(count(mock, isHistory)).toBe(0);
});

it("reads the history no more after a picture that found no checkpoint of it", async () => {
  let cached: number | undefined = 1196;
  const mock = ollama(undefined, chat => isSystem(chat) ? { prompt_eval_count: 1000 }
    : { prompt_eval_count: isHistory(chat) ? 1200 : 1500, prompt_eval_cached_count: isHistory(chat) ? 996 : cached, eval_count: 1 });
  await answer();
  for (const found of [1196, 996]) {
    cached = found;
    await read(idle());
    await readPicture(base, never(), helper);
    await answer();
  }
  expect(count(mock, isHistory)).toBe(2);
  await read(idle());
  expect(count(mock, isHistory)).toBe(2);
});

it.each(["picture", "answer"])("a %s that starts with the history queues behind it", async kind => {
  const mock = ollama(isHistory);
  await answer();
  const reading = read(idle());
  await vi.waitFor(() => expect(mock.held).toHaveLength(1));
  if (kind === "picture") await readPicture(base, never(), helper);
  else await answer();
  expect(mock.held[0].signal.aborted).toBe(false);
  expect(isPicture(mock.chats.at(-1)!)).toBe(kind === "picture");
  mock.held[0].release();
  await reading;
  // What followed is the latest turn: the history read certifies nothing.
  expect([...runners().values()][0].prefix).toMatchObject({ needsRefresh: true });
  expect([...runners().values()][0].prefix?.history).toBeUndefined();
});

it.each(["history", "picture language", "point", "whiteboard", "other", "cancel", "replace"])("aborts on %s", async how => {
  const mock = ollama(isHistory);
  await answer();
  const abort = new AbortController();
  const reading = read(idle(), helper, abort.signal);
  await vi.waitFor(() => expect(mock.held).toHaveLength(1));
  if (how === "history") await answer({ ...base, history: turns(2) });
  if (how === "picture language") await readPicture({ ...base, language: "it" }, never(), helper);
  if (how === "point") await ground();
  if (how === "whiteboard") await localJson("lfm3-vl", "s", "u", {}, { timeoutMs: 1000 });
  if (how === "other") expect(() => askBuddy("cloud", base)).toThrow();
  if (how === "cancel") abort.abort();
  const next = new AbortController();
  const replacing = how === "replace" ? read(idle(turns(2)), helper, next.signal) : undefined;
  expect(mock.held[0].signal.aborted).toBe(true);
  await reading;
  if (how === "replace") expect(pictureState.filowHistoryRead).toBeDefined();
  next.abort();
  await replacing;
  expect(pictureState.filowHistoryRead).toBeUndefined();
});

it("an early picture may follow the system read, and the history is then not read twice", async () => {
  let primed = false;
  const mock = ollama(chat => primed && isSystem(chat));
  await answer();
  await ground();
  primed = true;
  const reading = read(idle());
  await vi.waitFor(() => expect(mock.held).toHaveLength(1));
  await readPicture(base, never(), helper);
  expect(count(mock, isPicture)).toBe(1);
  mock.held[0].release();
  await reading;
  expect(count(mock, isHistory)).toBe(0);
});

it("waits for no picture that is read or kept for a question", async () => {
  const mock = ollama();
  await answer();
  await readPicture(base, never(), helper);
  expect(pictureState.filowPictureRead).toBeDefined();
  mock.chats.length = 0;
  await read(idle());
  expect(mock.chats).toEqual([]);
});

it("an aborted or failed read leaves no history to count on", async () => {
  const mock = ollama(isHistory);
  await answer();
  const abort = new AbortController();
  const reading = read(idle(), helper, abort.signal);
  await vi.waitFor(() => expect(mock.held).toHaveLength(1));
  abort.abort();
  await reading;
  expect([...runners().values()][0].prefix?.history).toBeUndefined();
});

it("logs numbers only", async () => {
  ollama();
  await answer();
  const logs = vi.fn();
  vi.stubGlobal("__filowPerfLog", logs);
  await read(idle());
  const lines = logs.mock.calls.map(([line]) => line as string);
  expect(lines).toEqual(expect.arrayContaining([expect.stringMatching(/local dispatch .*kind=history/), expect.stringMatching(/local read .*kind=history/)]));
  expect(lines.join()).not.toMatch(/private|answer 0/);
});
