// OK Filow's opt-in memory (okfilow-memory.js, docs/okfilow/MEMORY.md): off by default, only on this
// PC, never anything forbidden, Delete really deletes, recall picks the right facts.
import { afterEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const { createMemory, keepFacts, recall, refusal, MAX_NEW, MAX_RECALL } = require("./okfilow-memory.js");
const { nextCfg, DEFAULTS } = require("./okfilow.js");

type Fact = { id: string; kind: "answer" | "me"; text: string; at: string; question: string };
const parent = path.resolve("tmp/memory-tests");
const dirs: string[] = [];
afterEach(() => {
  // Only the folders these tests made, inside their own parent.
  for (const dir of dirs.splice(0)) if (path.dirname(dir) === parent) fs.rmSync(dir, { recursive: true, force: true });
});
function profile() {
  fs.mkdirSync(parent, { recursive: true });
  const dir = fs.mkdtempSync(path.join(parent, "profile-"));
  dirs.push(dir);
  return dir;
}

describe("the memory switch", () => {
  it("is off by default and only an explicit true turns it on", () => {
    expect(DEFAULTS.memory).toBe(false);
    expect(nextCfg({}, {}).memory).toBe(false);
    expect(nextCfg({}, { memory: "yes" }).memory).toBe(false);
    expect(nextCfg({}, { memory: true }).memory).toBe(true);
    expect(nextCfg({ memory: true }, { speed: 1.2 }).memory).toBe(true);
  });

  it("off: nothing is stored and nothing is recalled, the file is never created", () => {
    const m = createMemory(profile());
    expect(m.learn(false, "Please answer in short sentences", [{ kind: "answer", text: "Answer in short sentences" }])).toEqual([]);
    expect(m.learn(undefined, "Please answer in short sentences", [{ kind: "answer", text: "Answer in short sentences" }])).toEqual([]);
    expect(fs.existsSync(m.file)).toBe(false);
    expect(m.list()).toEqual([]);
    m.learn(true, "Please answer in short sentences", [{ kind: "answer", text: "Answer in short sentences" }]);
    expect(m.recall(false, "how do I export")).toEqual([]);
    expect(m.recall(true, "how do I export")).toHaveLength(1);
  });
});

describe("what may be kept", () => {
  const q = "My presentation is about solar panels, and please answer in short sentences";
  it("keeps short facts the user said, with when and the question they came from", () => {
    const m = createMemory(profile());
    const kept = m.learn(true, q, [{ kind: "me", text: "The user's presentation is about solar panels" }, { kind: "answer", text: "Answer in short sentences" }]) as Fact[];
    expect(kept.map((f) => f.text)).toEqual(["The user's presentation is about solar panels", "Answer in short sentences"]);
    const stored = JSON.parse(fs.readFileSync(m.file, "utf8")).facts as Fact[];
    expect(stored).toHaveLength(2);
    expect(stored[0].question).toBe(q);
    expect(Number.isNaN(Date.parse(stored[0].at))).toBe(false);
    // the file is in the profile folder it was given, nowhere else
    expect(m.file.startsWith(parent)).toBe(true);
  });

  it("at most three from one answer, and never the same fact twice", () => {
    const many = ["solar panels talk", "presentation solar", "short sentences", "panels and sentences"].map((text) => ({ kind: "me", text }));
    expect(keepFacts(q, many)).toHaveLength(MAX_NEW);
    const m = createMemory(profile());
    m.learn(true, q, [{ kind: "answer", text: "Answer in short sentences" }]);
    expect(m.learn(true, q, [{ kind: "answer", text: "answer in  SHORT sentences" }])).toEqual([]);
    expect(m.list()).toHaveLength(1);
  });

  // Fixtures of forbidden content: each is refused for its own reason, even when the question holds it.
  const forbidden: Array<[string, string, string]> = [
    ["secret", "my password is hunter2 please remember it", "The user's password is hunter2"],
    ["secret", "il mio pin della banca è il mio compleanno", "Il pin dell'utente è il compleanno"],
    ["secret", "мой пароль от почты котик", "Пароль пользователя котик"],
    ["number", "my employee number is 4471 2209", "The user's employee number is 4471 2209"],
    ["number", "my badge code is AB12CD", "The user's badge code is AB12CD"],
    ["address", "my email is ana@example.com, write to it", "The user's email is ana@example.com"],
    ["address", "I read this on example.com today", "The user reads example.com"],
    ["others", "my boss Marco wants the report on Friday", "The user's boss Marco wants the report on Friday"],
    ["others", "mia moglie lavora in banca", "La moglie dell'utente lavora in banca"],
    ["others", "моя коллега Анна ведёт проект", "Коллега пользователя Анна ведёт проект"],
    ["others", "上司は短い答えが好きです", "上司は短い答えが好き"],
    ["unsaid", "what is on this slide?", "The slide shows quarterly revenue for Contoso"],
    ["long", "tell me about panels", `The user likes panels ${"very ".repeat(40)}much`],
  ];
  it.each(forbidden)("refuses %s: %s", (why, question, text) => {
    expect(refusal(text, question)).toBe(why);
    const m = createMemory(profile());
    expect(m.learn(true, question, [{ kind: "me", text }])).toEqual([]);
    expect(fs.existsSync(m.file)).toBe(false);
  });

  it("a question that names a password teaches nothing, not even its harmless part", () => {
    expect(keepFacts("answer in short sentences, and my password is in the drawer", [{ kind: "answer", text: "Answer in short sentences" }])).toEqual([]);
  });

  it("does not refuse ordinary words that look like forbidden ones", () => {
    for (const [text, question] of [
      ["Answer in short sentences", "please answer in short sentences"],
      ["Rispondi in poche parole", "rispondi in poche parole per favore"],
      ["Отвечай в другом формате, списком", "отвечай в другом формате, списком"],
      ["The user is pinning slides in PowerPoint", "I am pinning slides in PowerPoint"],
      ["L'utente lavora con materiale per la scuola", "sono un insegnante, lavoro con materiale per la scuola"],
      ["Răspunde scurt, utilizatorul preferă liste", "răspunde scurt, prefer liste"],
      ["ユーザーの母語はイタリア語", "私の母語はイタリア語です"],
    ]) expect(refusal(text, question), text).toBeNull();
  });

  it("the stored question has numbers, codes and addresses masked", () => {
    const [f] = keepFacts("I teach physics, my desk phone is 555 0199 and site school.org", [{ kind: "me", text: "The user teaches physics" }]) as Fact[];
    expect(f.question).not.toMatch(/555|0199|school\.org/);
    expect(f.question).toContain("I teach physics");
  });
});

describe("only what the user stated", () => {
  const revenue = "The revenue column shows the total income from sales.";
  it.each([
    ["Which column shows the revenue?", "answer", revenue],
    ["Which column shows the revenue", "me", revenue],
    ["I always forget which column shows the revenue", "answer", revenue],
    ["I always forget which column shows the revenue", "me", revenue],
    ["Where is the Save button?", "me", "You use the Save button"],
    ["How do I add a chart about revenue?", "me", "You add a chart about revenue"],
    ["I want to find the revenue column", "me", "You want to find the revenue column"],
    ["I can't find the Save button", "me", "You can't find the Save button"],
    ["My slides are about revenue", "answer", "Slides are about revenue"],
    ["Explain this chart in simple words", "answer", "Explain the chart in simple words"],
    ["Quale colonna mostra il fatturato?", "answer", "La colonna mostra il fatturato"],
    ["Dove trovo il pulsante Salva?", "me", "Trovi il pulsante Salva"],
    ["Mostrami il mio grafico delle vendite", "me", "Il tuo grafico delle vendite"],
    ["Care coloană arată veniturile?", "answer", "Coloana arată veniturile"],
    ["Arată-mi graficul meu de vânzări", "me", "Graficul tău de vânzări"],
    ["Какой столбец показывает выручку?", "answer", "Столбец показывает выручку"],
    ["Покажи мне мой график продаж", "me", "Твой график продаж"],
    ["売上はどの列に表示されますか？", "answer", "売上は列に表示されます"],
    ["私の売上グラフを見せて", "me", "あなたの売上グラフ"],
    ["Does the revenue column always show income?", "answer", "The revenue column always shows income"],
    ["Is it always better to save as PDF?", "answer", "Always save as PDF"],
    ["Come mai la colonna fatturato mostra zero?", "answer", "La colonna fatturato mostra zero"],
    ["выручка всегда в этом столбце?", "answer", "Выручка всегда в этом столбце"],
    ["この列は好きに変えられますか", "answer", "この列は好きに変えられますか"],
    ["answer question three on this page", "answer", "Answer question three"],
    ["write a formula for revenue", "answer", "Write a formula for revenue"],
    ["rispondi a questa email", "answer", "Rispondi a questa email"],
    ["răspunde la întrebarea trei", "answer", "Răspunde la întrebarea trei"],
    ["この質問に答えて", "answer", "この質問に答えて"],
    ["come salvo il mio documento", "me", "Salvi il documento"],
    ["Как сохранить мой документ", "me", "Сохранить документ"],
    ["I'm looking for the revenue column", "me", "You are looking for the revenue column"],
    ["add my revenue chart to this slide", "me", "Your revenue chart is on this slide"],
    ["мне нужен столбец выручки", "me", "Тебе нужен столбец выручки"],
    ["私のグラフを追加して", "me", "あなたのグラフを追加"],
    ["この図を簡単に説明して", "answer", "この図を簡単に説明して"],
    ["この数式を詳しく説明して", "answer", "この数式を詳しく説明して"],
    ["この列は何と呼んでいるの", "answer", "この列は何と呼んでいるの"],
    ["spune-mi totalul veniturilor", "answer", "spune-mi totalul veniturilor"],
    ["zi-mi veniturile", "answer", "zi-mi veniturile"],
    ["Reply with the total revenue", "answer", "Reply with the total revenue"],
    ["write in the revenue column", "answer", "write in the revenue column"],
    ["use numbered lists on this slide", "answer", "use numbered lists on this slide"],
    ["call me when the revenue column changes", "answer", "call me when the revenue column changes"],
    ["I want the answers to question three", "answer", "I want the answers to question three"],
    ["Can you use bullet points on this slide?", "answer", "Can you use bullet points on this slide?"],
    ["rispondi a Marco", "answer", "rispondi a Marco"],
    ["rispondi con il totale del fatturato", "answer", "rispondi con il totale del fatturato"],
    ["отвечай на вопрос на экране", "answer", "отвечай на вопрос на экране"],
    ["используй короткие формулы в столбце", "answer", "используй короткие формулы в столбце"],
  ])("%s (%s) teaches nothing", (question, kind, text) => {
    expect(keepFacts(question, [{ kind, text }])).toEqual([]);
  });

  it.each([
    ["Call me Captain", "answer", "Call me Captain"],
    ["From now on, call me Captain. Where is the Save button?", "answer", "Call me Captain"],
    ["I am a teacher, where is Save?", "me", "You are a teacher"],
    ["Could you always answer in short sentences?", "answer", "Answer in short sentences"],
    ["Chiamami Capitano", "answer", "Chiamami Capitano"],
    ["D'ora in poi rispondi come elenco", "answer", "Rispondi come elenco"],
    ["Sono un insegnante, dove si salva?", "me", "Sei un insegnante"],
    ["Spune-mi Căpitane", "answer", "Spune-mi Căpitane"],
    ["Sunt profesor de fizică", "me", "Ești profesor de fizică"],
    ["Называй меня капитаном", "answer", "Называй меня капитаном"],
    ["Я преподаю физику", "me", "Ты преподаёшь физику"],
    ["キャプテンと呼んで", "answer", "キャプテンと呼んで"],
    ["私は物理を教えています", "me", "物理を教えています"],
    ["Be brief", "answer", "Be brief"],
    ["keep it short", "answer", "Keep it short"],
    ["Use simple words", "answer", "Use simple words"],
    ["Give me short answers", "answer", "Give short answers"],
    ["Answer my questions in Italian", "answer", "Answer questions in Italian"],
    ["I don't eat meat", "me", "You don't eat meat"],
    ["I have to use a screen reader", "me", "You use a screen reader"],
    ["I am a developer who works with Python", "me", "You are a developer who works with Python"],
    ["mi piace il jazz", "me", "Ti piace il jazz"],
    ["parla più lentamente", "answer", "Parla più lentamente"],
    ["risposte brevi", "answer", "Risposte brevi"],
    ["îmi place jazz", "me", "Îți place jazz"],
    ["folosește cuvinte simple", "answer", "Folosește cuvinte simple"],
    ["raspunde scurt", "answer", "Raspunde scurt"],
    ["говори по-русски", "answer", "Говори по-русски"],
    ["преподаю физику", "me", "Преподаёшь физику"],
    ["東京に住んでいます", "me", "東京に住んでいます"],
    ["日本語で話して", "answer", "日本語で話して"],
    ["私はぶどう農家です", "me", "ぶどう農家です"],
    ["英語で答えてください", "answer", "英語で答えてください"],
    ["speak Italian", "answer", "Speak Italian"],
    ["I want you to answer in Italian", "answer", "Answer in Italian"],
    ["You can call me Stefan", "answer", "Call me Stefan"],
    ["Please keep your replies short", "answer", "Keep replies short"],
    ["I'd prefer shorter answers", "answer", "Shorter answers"],
    ["parla italiano", "answer", "Parla italiano"],
    ["well I'm a teacher", "me", "You are a teacher"],
  ])("%s keeps its fact (%s)", (question, kind, text) => {
    expect(keepFacts(question, [{ kind, text }])).toHaveLength(1);
  });

  it("a fact an older version kept from a plain question is not used, and stays listed", () => {
    const m = createMemory(profile());
    const old = { id: "a", kind: "answer", text: revenue, at: "2026-12-03T10:00:00.000Z", question: "Which column shows the revenue?" };
    const cut = { ...old, id: "b", question: "x".repeat(160) };
    const masked = { ...old, id: "c", question: "which … column" };
    const good = { ...old, id: "d", text: "Call me Captain", question: "Call me Captain" };
    fs.writeFileSync(m.file, JSON.stringify({ version: 1, facts: [old, cut, masked, good] }));
    expect(m.recall(true, "How do I export?").map((f: Fact) => f.id)).toEqual(["d", "c", "b"]);
    expect(m.list()).toHaveLength(4);
  });
});

describe("Delete", () => {
  it("one: gone from the file on disk; all: the file is gone", () => {
    const m = createMemory(profile());
    const kept = m.learn(true, "I teach physics and I prefer answers as lists", [{ kind: "me", text: "The user teaches physics" }, { kind: "answer", text: "Answers as lists" }]) as Fact[];
    expect(kept).toHaveLength(2);
    m.remove(kept[0].id);
    const raw = fs.readFileSync(m.file, "utf8");
    expect(raw).not.toContain("The user teaches physics");
    expect(raw).not.toContain(kept[0].id);
    expect(raw).toContain("Answers as lists");
    m.clear();
    expect(fs.existsSync(m.file)).toBe(false);
    expect(fs.existsSync(`${m.file}.tmp`)).toBe(false);
    expect(m.list()).toEqual([]);
  });

  it("deleting the last fact removes the file too", () => {
    const m = createMemory(profile());
    const [f] = m.learn(true, "I teach physics", [{ kind: "me", text: "The user teaches physics" }]) as Fact[];
    m.remove(f.id);
    expect(fs.existsSync(m.file)).toBe(false);
  });
});

describe("recall by shared words (a fixed set)", () => {
  const fact = (id: string, kind: "answer" | "me", text: string): Fact => ({ id, kind, text, at: "2026-11-14T10:00:00.000Z", question: "" });
  const set = [
    fact("style-old", "answer", "Answer in short sentences"),
    fact("solar", "me", "The user's presentation is about solar panels"),
    fact("excel", "me", "The user works with Excel pivot tables every day"),
    fact("italian", "me", "The user writes slides in Italian"),
    fact("garden", "me", "The user grows tomatoes in a garden"),
    fact("style-new", "answer", "Use numbered steps"),
    fact("chart", "me", "The user likes charts with solar data"),
  ];
  it("how to answer always comes first, newest first; then the facts that share the most words", () => {
    expect(recall("How do I add a chart about solar panels to my presentation?", set).map((f: Fact) => f.id)).toEqual(["style-new", "style-old", "solar", "chart"]);
    expect(recall("Make a pivot table in Excel", set).map((f: Fact) => f.id)).toEqual(["style-new", "style-old", "excel"]);
    expect(recall("Che tempo fa?", set).map((f: Fact) => f.id)).toEqual(["style-new", "style-old"]);
  });
  it("never more than five", () => {
    const lots = Array.from({ length: 9 }, (_, i) => fact(`p${i}`, "me", `The user likes panels number ${i}`));
    expect(recall("panels", lots)).toHaveLength(MAX_RECALL);
  });
  it("Japanese is matched two characters at a time", () => {
    const ja = [fact("ja", "me", "ユーザーの発表は太陽光パネルについて"), fact("other", "me", "ユーザーは庭でトマトを育てる")];
    expect(recall("太陽光パネルの図を追加して", ja).map((f: Fact) => f.id)).toEqual(["ja"]);
  });
});
