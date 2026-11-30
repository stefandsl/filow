import { NextResponse } from "next/server";
import { answerTarget } from "./ground";
import { panelQuestion } from "./phoneAsk";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The route with its auth and model call faked: what it hands the model and what `lang` it returns.
const asked: Array<{ language?: string; uiLanguage?: string; knownTarget?: boolean }> = [];
/** The speed baseline's timing object each model call was given (lib/buddy/timing.ts). */
const timed: unknown[] = [];
const monitor = { enable: vi.fn(), disable: vi.fn() };
vi.mock("node:perf_hooks", async (original) => ({
  ...await original<typeof import("node:perf_hooks")>(),
  monitorEventLoopDelay: () => monitor,
}));
const waitForAbort = vi.fn<(signal: AbortSignal) => Promise<void>>();
vi.mock("@/lib/engineAuth", () => ({ requireEngine: vi.fn(() => null) }));
vi.mock("@/lib/buddy/providers", () => ({
  resolveBuddyProvider: () => "local",
  // the setup's screen helper (T2): a local answer that reads the picture
  resolveLocalHelper: async () => ({ model: "fake-vl", pictures: true }),
  askBuddy: async function* (_p: string, req: { language?: string; question: string }, signal: AbortSignal, _h?: unknown, _shape?: unknown, timing?: unknown) {
    asked.push(req);
    timed.push(timing);
    await waitForAbort(signal);
    if (signal.aborted) return;
    const rows = [...req.question.matchAll(/At \d+,\d+: (\[.*\])/g)].map(m => JSON.parse(m[1]) as string[]);
    const counts = rows.filter(row => Number.isFinite(Number(row[1])));
    yield counts.length ? counts.reduce((a, b) => Number(a[1]) > Number(b[1]) ? a : b)[0] + " had the most orders." : "ok";
  },
}));

const { POST } = await import("@/app/api/buddy/ask/route");
const image = "data:image/png;base64,iVBORw0KGgo=";
const ask = (question: string, language = "auto", acceptLanguage = "") =>
  POST(new Request("http://127.0.0.1/api/buddy/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(acceptLanguage ? { "Accept-Language": acceptLanguage } : {}) },
    body: JSON.stringify({ question, images: [image], screens: [{ index: 1, width: 10, height: 10 }], language }),
  }));

describe("/api/buddy/ask answers in the question's language and says which", () => {
  beforeEach(() => { asked.length = 0; });

  it.each([["http://127.0.0.1:49199", true], ["http://remote.example", false]])("scopes worksheet rows to the on-device picture model at %s", async (address, local) => {
    vi.stubEnv("OLLAMA_URL", address);
    try {
      const cells = [["A · Month", "B · Orders"], ["February", "31"], ["March", "42"]].flatMap((row, y) =>
        row.map((name, x) => ({ name, screen: 1, type: "DataItem", x1: 100 * x, x2: 100 * x + 90, y1: 50 * y, y2: 50 * y + 40 })));
      const question = "Which month had the most orders?";
      const response = await POST(new Request("http://localhost/api/buddy/ask", {
        method: "POST", body: JSON.stringify({ question, images: [image], screens: [{index:1,width:800,height:600}], elements: cells.reverse() }),
      }));
      const answer = await response.text();
      expect(answerTarget(question, answer, cells)?.name).toBe(local ? "March" : undefined);
      if (local) expect(asked[0]).toHaveProperty("question", expect.stringMatching(/Month.*Orders[\s\S]*February.*31[\s\S]*March.*42/));
    } finally { vi.unstubAllEnvs(); }
  });

  it("sends lang with the answer and names it to the model", async () => {
    const res = await ask("Где кнопка Export в Adobe Premiere Pro?");
    await res.text();
    expect(res.headers.get("X-Buddy-Lang")).toBe("ru");
    expect(asked[0].language).toBe("ru");
  });

  it.each([
    ["Dove si trova il pulsante Salva?", "it"],
    ["Где кнопка сохранения?", "ru"],
    ["Unde este butonul de salvare?", "ro"],
    ["保存ボタンはどこですか？", "ja"],
    ["Where is the Save button?", "en"],
    ["42", "ro"],
    ["Dove è il pulsante 'Сохранить'?", "it"],
    ["What does 保存 mean?", "en"],
  ])("uses the request language, then the panel language, for %s", async (question, lang) => {
    const response = await POST(new Request("http://localhost/api/buddy/ask", {
      method: "POST", headers: { "Accept-Language": "en-US" },
      body: JSON.stringify({ question, sees: false, language: "ja", uiLanguage: "ro" }),
    }));
    await response.text();
    expect(asked[0].language).toBe(lang);
    expect(response.headers.get("X-Buddy-Lang")).toBe(lang);
  });

  it.each([true, false])("keeps the Italian request language with English selected text (panel hint %s)", async (sendHint) => {
    const note = '(Text I have selected: "Where is the Save button?")';
    const fields = panelQuestion("presenter", "Salva questo?", note, "ru");
    expect(fields).toMatchObject({ question: "Salva questo?\n" + note, requestLanguage: "it" });
    const res = await POST(new Request("http://localhost/api/buddy/ask", {
      method: "POST",
      body: JSON.stringify({ ...fields, sees: false, requestLanguage: sendHint ? fields.requestLanguage : undefined }),
    }));
    await res.text();
    expect(asked[0].language).toBe("it");
    expect(res.headers.get("X-Buddy-Lang")).toBe("it");
  });

  it("carries UI language for app words separately from the model language", async () => {
    const response = await POST(new Request("http://127.0.0.1/api/buddy/ask", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "Where is Save?", language: "en", uiLanguage: "it", images: [image], screens: [{index:1,width:10,height:10}] }),
    }));
    await response.text();
    expect(asked[0]).toMatchObject({language:"en",uiLanguage:"it"});
    expect(response.headers.get("X-Buddy-Lang")).toBe("en");
  });
  it.each([
    ["Where is Pay now?", true, true],
    ["Where is Pay now?", false, false],
    ["Show me how to use Pay now", true, false],
  ])("derives the target flag from UIA and intent, ignoring the body flag: %s", async (question, hasTarget, expected) => {
    const response = await POST(new Request("http://127.0.0.1/api/buddy/ask", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({question,knownTarget:true,language:"en",images:[image],screens:[{index:1,width:10,height:10}],elements:hasTarget ? [{name:"Pay now",screen:1,x1:100,y1:100,x2:200,y2:140}] : []}),
    }));
    await response.text(); expect(asked[0].knownTarget).toBe(expected);
  });

  it("falls back to the interface language, then English for lang while the model mirrors the question", async () => {
    const it1 = await ask("ok", "auto", "it-IT,it;q=0.9");
    await it1.text();
    expect(it1.headers.get("X-Buddy-Lang")).toBe("it");
    const none = await ask("ok", "auto", "de-DE");
    await none.text();
    expect(none.headers.get("X-Buddy-Lang")).toBe("en");
    expect(asked[1].language).toBe("auto");
  });
});

describe("/api/buddy/ask speed baseline marks (X-Filow-Run, lib/buddy/timing.ts)", () => {
  const lines: string[] = [];
  const g = globalThis as { __filowPerfLog?: (line: string) => void };
  beforeEach(() => { asked.length = 0; timed.length = 0; lines.length = 0; g.__filowPerfLog = (l) => lines.push(l); });
  const run = (question: string, header?: string, signal?: AbortSignal) =>
    POST(new Request("http://127.0.0.1/api/buddy/ask", {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", ...(header ? { "X-Filow-Run": header } : {}) },
      body: JSON.stringify({ question, images: [image], screens: [{ index: 1, width: 10, height: 10 }] }),
    }));

  it.each(["done", "aborted", "denied"])("disables the delay monitor once when %s", async (end) => {
    monitor.enable.mockClear();
    monitor.disable.mockClear();
    const controller = new AbortController();
    if (end === "denied") {
      const { requireEngine } = await import("@/lib/engineAuth");
      vi.mocked(requireEngine).mockReturnValueOnce(new NextResponse(null, { status: 403 }));
    }
    if (end === "aborted") {
      waitForAbort.mockImplementationOnce(signal => new Promise(resolve => {
        signal.addEventListener("abort", () => resolve(), { once: true });
      }));
    }
    const response = await run("Where is Save?", "7", controller.signal);
    expect(response.status).toBe(end === "denied" ? 403 : 200);
    if (end === "aborted") {
      expect(monitor.disable).not.toHaveBeenCalled();
      controller.abort();
    }
    const body = await response.text();
    expect(body).toBe(end === "done" ? "ok" : "");
    expect(monitor.enable).toHaveBeenCalledTimes(1);
    expect(monitor.disable).toHaveBeenCalledTimes(1);
  });

  it("measures the main answer of a run and writes one line of numbers and fixed names", async () => {
    await (await run("Where is the QUOKKA-4417 Pay now button?", "7")).text();
    expect(timed).toHaveLength(1);
    expect(timed[0]).toMatchObject({ run: "7", images: 1, model: "fake-vl" });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^okfilow: server run 7 main: received 0, helperResolved \d+, routeFirstChunk \d+ ms; (?:eventLoopMax \d+ ms)?; images 1; model fake-vl$/);
    expect(lines.join("\n")).not.toContain("QUOKKA");
  });

  it("labels the grounding request of a run, and measures nothing without a run id", async () => {
    await (await run("Where is the Pay now button?", "7g")).text();
    expect(lines[0]).toMatch(/^okfilow: server run 7g ground: /);
    lines.length = 0;
    timed.length = 0;
    await (await run("Where is the Pay now button?")).text();
    expect(timed).toEqual([null]);
    expect(lines).toEqual([]);
  });

  it("gives no timing to the drawing path (only the main answer calls are measured)", async () => {
    await (await run("draw a picture of a heart", "8")).text();
    expect(timed.length).toBeGreaterThan(0);
    expect(timed.every((t) => t === undefined)).toBe(true);
  });
});
