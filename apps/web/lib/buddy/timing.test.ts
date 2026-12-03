import fs from "node:fs";
import path from "node:path";
import { imageBatchWork, startImageTiming } from "./ollama-image-timing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { askOllama, type BuddyAskRequest, type LocalHelper } from "./providers";
import { localJson } from "../whiteboard/local";
import { prepareLocalChat } from "./local-runner";
import { createServerTiming, logLocalRead, logServerTiming, mark, serverTimingLine, takeOllamaDone, type ServerTiming } from "./timing";

afterEach(() => {
  vi.unstubAllGlobals();
  delete (globalThis as { __filowPerfLog?: unknown }).__filowPerfLog;
});

const stream = (lines: string[]) => new ReadableStream<Uint8Array>({
  start(c) { for (const l of lines) c.enqueue(new TextEncoder().encode(l + "\n")); c.close(); },
});
const req: BuddyAskRequest = { question: "Where is Pay now?", images: [], screens: [], history: [] } as unknown as BuddyAskRequest;
const helper = { model: "lfm3-vl", pictures: false } as LocalHelper;

describe("server timing (the speed baseline's server marks)", () => {
  it("measures only a request that names its run, the answer or its grounding request", () => {
    for (const bad of [null, undefined, "", "abc", "7; rm", "7gg", "-1", "1234567890"]) expect(createServerTiming(bad), String(bad)).toBeNull();
    expect(createServerTiming("7", 1000)).toEqual({ run: "7", marks: { received: 1000 }, ollama: {} });
    expect(createServerTiming(" 12g ", 5)?.run).toBe("12g");
  });

  it("keeps the first time of each mark", () => {
    const t = createServerTiming("3", 100)!;
    mark(t, "ollamaFirstByte", 400);
    mark(t, "ollamaFirstByte", 900);
    mark(null, "ollamaSent", 1);
    expect(t.marks.ollamaFirstByte).toBe(400);
  });

  it("writes whole milliseconds from `received`, Ollama's own durations and counts, the image count and the model", () => {
    const t = createServerTiming("7", 1000)!;
    Object.assign(t.marks, { helperResolved: 1210.4, ollamaSent: 1230, answerSent: 1310, ollamaRawChunk: 4001, ollamaFirstByte: 4120, routeFirstChunk: 4123 });
    takeOllamaDone(t, { load_duration: 0, prompt_eval_duration: 2_710_000_000, prompt_eval_count: 1840, prompt_eval_cached_count: 1634, eval_count: 96 });
    Object.assign(t, { images: 1, model: "lfm3-vl", eventLoopMaxMs: 53.8 });
    expect(serverTimingLine(t)).toBe("okfilow: server run 7 main: received 0, helperResolved 210, ollamaSent 230, answerSent 310, ollamaRawChunk 3001, ollamaFirstByte 3120, routeFirstChunk 3123 ms; queueWaitMax 100 ms, eventLoopMax 54 ms, load 0, promptEval 2710 ms, prompt 1840 tok, eval 96 tok, cached 1634 tok; images 1; model lfm3-vl");
  });

  it("never lets a word through: strings, unknown names, non-finite values and odd model names are dropped", () => {
    const t = createServerTiming("7g", 0)!;
    (t.marks as Record<string, unknown>).helperResolved = "QUOKKA-4417";
    (t.marks as Record<string, unknown>).secret = 5;
    t.marks.ollamaSent = Number.NaN;
    t.marks.ollamaFirstByte = Number.POSITIVE_INFINITY;
    takeOllamaDone(t, { load_duration: "QUOKKA", prompt_eval_duration: -5, prompt_eval_count: 1.5, prompt_eval_cached_count: "QUOKKA", eval_count: "9" });
    Object.assign(t, { images: "QUOKKA", model: "Where is QUOKKA-4417?" });
    const line = serverTimingLine(t);
    expect(line).toBe("okfilow: server run 7g ground: received 0 ms; ; images 0; model -");
    expect(line).not.toMatch(/QUOKKA|secret|NaN|Infinity/);
  });

  it("goes to the desktop shell's log function when there is one, and to nowhere otherwise", () => {
    const t = createServerTiming("1", 0)!;
    expect(() => logServerTiming(t)).not.toThrow();
    const lines: string[] = [];
    (globalThis as { __filowPerfLog?: (l: string) => void }).__filowPerfLog = (l) => lines.push(l);
    logServerTiming(t);
    logServerTiming(null);
    expect(lines).toEqual([serverTimingLine(t)]);
    (globalThis as { __filowPerfLog?: (l: string) => void }).__filowPerfLog = () => { throw new Error("disk full"); };
    expect(() => logServerTiming(t)).not.toThrow();
  });
});

describe("askOllama marks the request it sends and what Ollama says", () => {

  it("sets ollamaSent before the call, ollamaFirstByte at the first line and the counts from the done line", async () => {
    let calledAt = 0;
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      if (String(url).endsWith("/api/version")) return Response.json({ version: "0.40.0" });
      calledAt = Date.now();
      return new Response(stream([JSON.stringify({ message: { content: "Top right." } }), JSON.stringify({ done: true, load_duration: 5_000_000, prompt_eval_duration: 2_000_000_000, prompt_eval_count: 900, eval_count: 12 })]), { status: 200 });
    }));
    const t: ServerTiming = createServerTiming("4", Date.now())!;
    let said = "";
    for await (const piece of askOllama(req, undefined, helper, undefined, t)) said += piece;
    expect(said).toBe("Top right.");
    expect(t.marks.ollamaSent).toBeLessThanOrEqual(calledAt);
    expect(t.marks.ollamaRawChunk).toBeLessThanOrEqual(t.marks.ollamaFirstByte!);
    expect(t.marks.ollamaFirstByte).toBeGreaterThanOrEqual(calledAt);
    expect(t.ollama).toEqual({ loadMs: 5, promptEvalMs: 2000, promptTokens: 900, evalTokens: 12 });
  });

  it("works unmeasured as before", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url) => String(url).endsWith("/api/version") ? Response.json({ version: "0.40.0" }) : new Response(stream([JSON.stringify({ message: { content: "Hi" }, done: true })]), { status: 200 })));
    let said = "";
    for await (const piece of askOllama(req, undefined, helper)) said += piece;
    expect(said).toBe("Hi");
  });

  it("records the local dispatch shape for questions and intervening calls without logging their content", async () => {
    const log = vi.fn();
    vi.stubGlobal("__filowPerfLog", log);
    vi.stubGlobal("fetch", vi.fn(async (url) => String(url).endsWith("/api/version")
      ? Response.json({ version: "0.40.0" })
      : new Response(stream([JSON.stringify({ done: true, message: { content: "private answer" } })]))));
    const picture = { ...req, images: ["data:image/jpeg;base64,AAAA"], screens: [{ index: 1, width: 512, height: 288 }],
      history: [{ role: "user" as const, text: "private history" }] };
    const chosen = { ...helper, pictures: true };
    const { LEARN_SYSTEM } = await import("./memory");
    for await (const piece of askOllama(picture, undefined, chosen, { system: "private system", maxTokens: 10 }, createServerTiming("4"))) expect(piece).toBe("private answer");
    for await (const piece of askOllama(req, undefined, helper, { system: LEARN_SYSTEM, maxTokens: 10 })) expect(piece).toBe("private answer");
    const lines = log.mock.calls.map(([line]) => line).join("\n");
    expect(lines).toMatch(/run=4 kind=structured ctx=8192 batch=512 history=1 images=1 sizes=512x288/);
    expect(lines).toContain("run=- kind=learn");
    expect(lines).not.toMatch(/private|AAAA|Pay now/);
  });
});

it("writes the tokens the runner evaluated and the image tokens when they are known", () => {
  const t = createServerTiming("7", 1000)!;
  Object.assign(t.ollama, { runnerEvalTokens: 903, imageTokens: 144 });
  expect(serverTimingLine(t)).toContain("runnerEval 903 tok, imageTokens 144 tok; images");
});

it("says what was read without inventing a cached count of zero", () => {
  const log = vi.fn();
  vi.stubGlobal("__filowPerfLog", log);
  logLocalRead("answer", "7", { prompt_eval_count: 1980, prompt_eval_duration: 7_000_000_000 });
  logLocalRead("answer", "7; secret", { prompt_eval_count: "secret", prompt_eval_cached_count: 12 });
  expect(log.mock.calls.map(([line]) => line)).toEqual([
    "okfilow: local read run=7 kind=answer prompt=1980 cached=- eval=- promptEvalMs=7000",
    "okfilow: local read run=- kind=answer prompt=- cached=12 eval=- promptEvalMs=-",
  ]);
  vi.stubGlobal("__filowPerfLog", () => { throw new Error("full"); });
  expect(() => logLocalRead("answer", "7", {})).not.toThrow();
});

it("traces the prefix read, the answer, its retry and the whiteboard call on the same model", async () => {
  const log = vi.fn();
  vi.stubGlobal("__filowPerfLog", log);
  const reply = (content: string) => ({ done: true, message: { content }, prompt_eval_count: 1900, prompt_eval_cached_count: 1700, eval_count: 3, prompt_eval_duration: 5_000_000 });
  let chats = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: unknown, init?: RequestInit) => {
    if (String(url).endsWith("/api/version")) return Response.json({ version: "0.40.0" });
    if (!String(init?.body ?? "").includes('"stream":true')) return Response.json(reply("{}"));
    return new Response(stream([JSON.stringify(reply(chats++ ? "Hi" : ""))]));
  }));
  const base = "http://127.0.0.1:11999";
  await prepareLocalChat("lfm3-vl", base, { run: "8", question: "private", imageCount: 0 }, "private system", {}, AbortSignal.timeout(5000));
  for await (const piece of askOllama(req, undefined, helper, undefined, createServerTiming("8"))) void piece;
  await localJson("lfm3-vl", "private system", "private", {}, { timeoutMs: 5000, maxTokens: 5 });
  const lines = log.mock.calls.map(([line]) => String(line));
  expect(lines.filter((l) => /local (dispatch|read) run=8 kind=prefix/.test(l))).toHaveLength(2);
  expect(lines.filter((l) => /local dispatch run=8 kind=(answer|target)/.test(l))).toHaveLength(2);
  expect(lines.filter((l) => /local read run=8 kind=(answer|target) prompt=1900 cached=1700 eval=3 promptEvalMs=5$/.test(l))).toHaveLength(2);
  expect(lines.filter((l) => /local (dispatch|read) run=- kind=whiteboard/.test(l))).toHaveLength(2);
  expect(lines.join("\n")).not.toContain("private");
});

it("attributes the image batch only to a single matching runner task", () => {
  const log = [
    "slot launch_slot_: id  0 | task 21 | processing task, is_child = 0",
    "slot encode_mtmd_: id  0 | task 21 | encoding mtmd batch from idx = 1637, n_chunks = 1",
    "image decoded (batch 1/1) in 477 ms",
    "slot print_timing: id  0 | task 21 | prompt eval time =    3389.82 ms / 903 tokens",
  ].join("\n");
  expect(imageBatchWork(log, 3389.816)).toMatchObject({ imageBatchMs: 477, runnerEvalTokens: 903 });
  expect(imageBatchWork(log, 3370)).toBeUndefined();
  expect(imageBatchWork(log + "\n" + log, 3389.82)).toBeUndefined();
  expect(imageBatchWork(log.replace("task 21 | prompt", "task 22 | prompt"), 3389.82)).toBeUndefined();
});

it.skipIf(process.platform !== "win32")("samples local slot and image stages, then matches the reply to the log", async () => {
  const temp = path.resolve("tmp");
  fs.mkdirSync(temp, { recursive: true });
  const dir = fs.mkdtempSync(path.join(temp, "runner-timing-"));
  const file = path.join(dir, "Ollama", "server.log");
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, "older task\n");
  vi.stubGlobal("__filowPerfLog", vi.fn());
  vi.stubEnv("LOCALAPPDATA", dir);
  vi.useFakeTimers();
  try {
    expect(startImageTiming("http://elsewhere.invalid:11434")).toBeUndefined();
    const probe = startImageTiming("http://127.0.0.1:11434")!;
    const sent = Date.now();
    try {
      fs.appendFileSync(file, "slot launch_slot_: id  0 | task 21 | processing task, is_child = 0\n");
      vi.advanceTimersByTime(40);
      fs.appendFileSync(file, "slot encode_mtmd_: id  0 | task 21 | encoding mtmd batch from idx = 1637\n");
      vi.advanceTimersByTime(80);
      fs.appendFileSync(file, "decoding image batch 1/1, n_tokens_batch = 144\n");
      vi.advanceTimersByTime(40);
    } finally { probe.stop(); }
    fs.appendFileSync(file, "image decoded (batch 1/1) in 477 ms\nslot print_timing: id  0 | task 21 | prompt eval time = 3389.82 ms / 210 tokens\n");
    expect(await probe.finish(3389.82, sent)).toEqual({ slotObservedMs: 40, imageEncodeEstMs: 80, imageBatchMs: 477, imageTokens: 144, runnerEvalTokens: 210 });
    expect(await probe.finish(123, sent)).toBeUndefined();
  } finally {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
