import { readFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { runInNewContext } from "node:vm";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserStt } from "./browser";
import { ElevenLabsStt } from "./elevenlabs";
import { OpenAiStt } from "./openai";
import { LocalWhisperStt } from "./whisper";
import { SherpaStt } from "./sherpa";

const fakes = vi.hoisted(() => ({ pcm: null as any, worker: null as any, opening: null as Promise<void> | null, micStop: null as any }));
vi.mock("./mic", () => ({ startMic: async (_rate: number, fn: unknown) => { fakes.pcm = fn; await fakes.opening; return { stop: (fakes.micStop = vi.fn()) }; }, toBase64: () => "fake-pcm" }));
vi.mock("./whisperModels", () => ({ selectedWhisperModel: () => "fake", createWhisperWorker: () => fakes.worker }));
class Socket {
  static OPEN = 1;
  static last: Socket;
  readyState = 1;
  onopen?: () => void;
  onmessage?: (ev: { data: string }) => void;
  sent: any[] = [];
  constructor() { Socket.last = this; queueMicrotask(() => this.onopen?.()); }
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { this.readyState = 3; }
  deliver(msg: unknown) { this.onmessage?.({ data: JSON.stringify(msg) }); }
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { setInterval, clearInterval });
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ token: "fake", value: "fake" })));
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

function desktopSession() {
  class Worker extends EventEmitter {
    postMessage = vi.fn((m: { type: string }) => {
      if (m.type === "init") queueMicrotask(() => this.emit("message", { type: "ready", loadMs: 0 }));
    });
  }
  const module = { exports: {} as any };
  const modules: Record<string, unknown> = {
    "node:fs": { existsSync: () => true }, "node:os": { cpus: () => [0, 1, 2, 3], totalmem: () => 16 * 2 ** 30 },
    "node:path": path, "node:https": {}, "node:child_process": {},
    "node:worker_threads": { Worker }, "./stt-download": {}, "./download": {}, "./integrity": {}, "./model-files": {},
    // no task is chosen for a model in this fixture (apps/desktop/model-roles.js)
    "./model-roles": { speechPin: () => null },
  };
  runInNewContext(readFileSync(new URL("../../../apps/desktop/stt.js", import.meta.url), "utf8"), {
    require: (id: string) => modules[id], module, __dirname: "G:/fake",
  });
  return new module.exports.SttSession("G:/fake");
}

describe("Step 4 stop seams", () => {
  it("reports an active worker exit once, drops late results and starts a new worker on demand", async () => {
    const session = desktopSession();
    const listeners = new Set<(r: unknown) => void>();
    session.onResult = (r: unknown) => listeners.forEach(fn => fn(r));
    session.onError = (error: string) => session.onResult({ partial: "", committed: "", error });
    vi.stubGlobal("filow", { stt: {
      status: async () => ({ model: "ready" }), start: () => session.start("auto"), stop: () => session.stop(), feed() {},
      onResult(fn: (r: unknown) => void) { listeners.add(fn); return () => listeners.delete(fn); },
    } });
    const backend = new SherpaStt();
    const onError = vi.fn(() => backend.stop());
    const onTranscript = vi.fn();
    await backend.start({ onError, onTranscript });
    const old = session.worker;
    old.emit("exit", 1);
    expect(onError).toHaveBeenCalledOnce();
    expect(session.worker).toBeNull();
    await backend.start({ onError, onTranscript });
    old.emit("message", { type: "result", committed: "old", partial: "" });
    session.worker.emit("message", { type: "result", committed: "fresh", partial: "" });
    expect(onTranscript.mock.calls).toEqual([[{ committed: "fresh ", partial: "" }]]);
    backend.stop();
    session.worker.emit("message", { type: "stopped" });
  });
  // Contract: apps/desktop/stt-worker.js stop branch: "flush what is still in the stream"; Q3.
  it("Sherpa stop must deliver the worker's final committed utterance", async () => {
    const listeners = new Set<(r: any) => void>();
    let receive!: (m: unknown) => void;
    const posted: any[] = [];
    // Execute the real worker's protocol against a fake recognizer, including inputFinished.
    const inputFinished = vi.fn();
    // The silence fed after the last word before inputFinished (a streaming model needs it to finish
    // the last word: "Friday" came out as "Fri" without it).
    const finishedBeforePad: number[] = [];
    const acceptWaveform = vi.fn((w: { samples: Float32Array }) => { finishedBeforePad.push(inputFinished.mock.calls.length); return w; });
    const recognizer = { createStream: () => ({ inputFinished, acceptWaveform, setOption() {} }), isReady: () => false,
      getResult: () => ({ text: "last utterance" }) };
    runInNewContext(readFileSync(new URL("../../../apps/desktop/stt-worker.js", import.meta.url), "utf8"), {
      require: (id: string) => id === "node:path" ? path : id === "node:worker_threads" ? { parentPort: {
        on: (_event: string, fn: typeof receive) => { receive = fn; },
        postMessage: (m: any) => { posted.push(m); if (m.type === "result") for (const fn of listeners) fn(m); },
      } } : { OnlineRecognizer: function () { return recognizer; } },
    });
    vi.stubGlobal("filow", { stt: {
      status: async () => ({ model: "ready" }), start: async () => { receive({ type: "init", dir: "fake" }); },
      onResult: (fn: (r: any) => void) => { listeners.add(fn); return () => listeners.delete(fn); },
      stop: () => receive({ type: "stop" }), feed() {},
    } });
    const transcript = vi.fn(); const backend = new SherpaStt();
    await backend.start({ onTranscript: transcript, onError: vi.fn() }); backend.stop();
    expect(inputFinished).toHaveBeenCalledOnce();
    const pad = acceptWaveform.mock.calls.at(-1)?.[0].samples as Float32Array;
    expect(pad.length).toBeGreaterThanOrEqual(8000);
    expect(pad.every((v) => v === 0)).toBe(true);
    expect(finishedBeforePad).toEqual([0]); // the silence goes in before inputFinished
    expect(posted).toContainEqual({ type: "result", partial: "", committed: "last utterance" });
    expect(transcript, "worker flush must reach the take before the result subscription is removed")
      .toHaveBeenCalledWith({ committed: "last utterance ", partial: "" });
    await Promise.resolve();
    expect(listeners.size).toBe(0);
    inputFinished.mockImplementationOnce(() => { throw new Error("fake flush error"); });
    receive({ type: "stop" });
    expect(posted.slice(-2)).toEqual([{ type: "error", message: "fake flush error" }, { type: "stopped" }]);
  });
  it("Sherpa keeps its subscription through asynchronous desktop flush and drains before restarting", async () => {
    const session = desktopSession();
    const listeners = new Set<(r: any) => void>();
    session.onResult = (r: any) => { for (const fn of listeners) fn(r); };
    const stop = vi.fn(() => session.stop());
    vi.stubGlobal("filow", { stt: {
      status: async () => ({ model: "ready" }), start: (language: string) => session.start(language), stop, feed() {},
      onResult: (fn: (r: any) => void) => { listeners.add(fn); return () => listeners.delete(fn); },
    } });
    const backend = new SherpaStt(); const transcript = vi.fn(); const nextTranscript = vi.fn();
    await backend.start({ onTranscript: transcript, onError: vi.fn() });
    const worker = session.worker;
    backend.stop(); backend.stop();
    expect(stop).toHaveBeenCalledOnce();
    expect(listeners.size).toBe(1);
    const restarting = backend.start({ onTranscript: nextTranscript, onError: vi.fn() });
    await Promise.resolve();
    expect(worker.postMessage.mock.calls.map(([m]: any[]) => m.type)).toEqual(["init", "stop"]);
    // Separate worker/IPC turns: the stop request cannot acknowledge the flush yet.
    worker.emit("message", { type: "result", partial: "", committed: "last utterance" });
    expect(transcript).toHaveBeenCalledWith({ committed: "last utterance ", partial: "" });
    expect(nextTranscript).not.toHaveBeenCalled();
    expect(listeners.size).toBe(1);
    worker.emit("message", { type: "stopped" });
    await restarting;
    worker.emit("message", { type: "result", partial: "", committed: "new take" });
    expect(transcript).toHaveBeenCalledTimes(1);
    expect(nextTranscript).toHaveBeenCalledWith({ committed: "new take ", partial: "" });
    expect(listeners.size).toBe(1);
    backend.stop(); worker.emit("message", { type: "stopped" });
    await vi.advanceTimersByTimeAsync(0);
    expect(listeners.size).toBe(0);
  });
  it.each(["stopped", "error", "exit", "crash"])("desktop stop settles and removes temporary listeners on %s", async (event) => {
    const session = desktopSession();
    await session.stop(); // no running worker
    await session.start("auto");
    const worker = session.worker;
    const counts = ["message", "error", "exit"].map(e => worker.listenerCount(e));
    const stopping = session.stop();
    expect(session.stop()).toBe(stopping);
    if (event === "exit") worker.emit("exit", 1);
    else if (event === "crash") worker.emit("error", new Error("fake crash"));
    else {
      if (event === "error") {
        worker.emit("message", { type: "error", message: "fake error" });
        // A queued feed error is not a stop acknowledgement.
        expect(worker.listenerCount("message")).toBe(counts[0] + 1);
      }
      worker.emit("message", { type: "stopped" });
    }
    await stopping;
    expect(["message", "error", "exit"].map(e => worker.listenerCount(e))).toEqual(counts);
  });
  it("characterizes Whisper stop: buffered PCM and in-flight recognition are discarded", async () => {
    const posted: any[] = []; const terminate = vi.fn();
    fakes.worker = { onmessage: null, terminate, postMessage(m: any) {
      posted.push(m); if (m.type === "load") this.onmessage({ data: { type: "ready" } });
    } };
    const transcript = vi.fn(); const backend = new LocalWhisperStt("fake");
    await backend.start({ onTranscript: transcript, onError: vi.fn() });
    fakes.pcm(new Int16Array(16000).fill(1000).buffer);
    await vi.advanceTimersByTimeAsync(4000);
    fakes.pcm(new Int16Array(16000).fill(1000).buffer);
    backend.stop();
    expect(posted.filter(m => m.type === "transcribe")).toHaveLength(1);
    expect(terminate).toHaveBeenCalledOnce();
    expect(transcript.mock.calls.filter(c => c[0].committed)).toHaveLength(0);
  });
  it("characterizes Browser stop: abort is used, and an already queued result still delivers", async () => {
    const rec = { start() {}, stop: vi.fn(), abort: vi.fn(), onresult: null as any };
    vi.stubGlobal("window", { SpeechRecognition: function () { return rec; } });
    vi.stubGlobal("navigator", { language: "en-US" });
    const transcript = vi.fn(); const backend = new BrowserStt();
    await backend.start({ onTranscript: transcript, onError: vi.fn() }); backend.stop();
    rec.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "queued" } }] });
    expect(rec.abort).toHaveBeenCalledOnce(); expect(rec.stop).not.toHaveBeenCalled();
    expect(transcript).toHaveBeenCalledWith({ committed: "queued ", partial: "" });
  });
  for (const kind of ["openai", "elevenlabs"] as const) {
    it(`characterizes ${kind} stop: no final commit and queued text still delivers`, async () => {
      const transcript = vi.fn(); const backend = kind === "openai" ? new OpenAiStt() : new ElevenLabsStt();
      await backend.start({ onTranscript: transcript, onError: vi.fn() });
      fakes.pcm(new Int16Array(24000).fill(1000).buffer);
      const socket = Socket.last; backend.stop();
      expect(socket.sent.some(m => m.type === "input_audio_buffer.commit" || m.commit === true)).toBe(false);
      socket.deliver(kind === "openai" ? { type: "conversation.item.input_audio_transcription.completed", transcript: "queued" }
        : { message_type: "committed_transcript", text: "queued" });
      expect(transcript).toHaveBeenCalledWith({ committed: "queued ", partial: "" });
    });
    it(`${kind}: a stop while it still connects leaves no open socket and no microphone`, async () => {
      const make = () => kind === "openai" ? new OpenAiStt() : new ElevenLabsStt();
      const handlers = { onTranscript: vi.fn(), onError: vi.fn() };
      // Stopped while the token is on its way: no socket is opened at all.
      const before = Socket.last; fakes.pcm = null;
      const early = make(); const first = early.start(handlers); early.stop(); await first.catch(() => {});
      expect(Socket.last).toBe(before);
      expect(fakes.pcm).toBeNull();
      // Stopped while the socket opens: it is closed again and the microphone stays off.
      const late = make(); const second = late.start(handlers);
      while (Socket.last === before) await Promise.resolve();
      late.stop(); await second.catch(() => {});
      expect(Socket.last.readyState).toBe(3);
      expect(fakes.pcm).toBeNull();
      // Stopped while the microphone opens: it is closed as soon as it is there.
      let open!: () => void; fakes.opening = new Promise<void>((r) => { open = r; });
      const mic = make(); const third = mic.start(handlers);
      for (let i = 0; i < 50 && !fakes.pcm; i++) await Promise.resolve();
      mic.stop(); fakes.micStop = null; open(); await third; fakes.opening = null;
      expect(fakes.micStop).toHaveBeenCalledOnce();
      expect(handlers.onError).not.toHaveBeenCalled();
    });
  }
});
