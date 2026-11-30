import { describe, expect, it, vi } from "vitest";
import { createProgressiveSpeech } from "./progressive";
import { parseBuddyAnswer } from "./prompt";
import { createAnswerTurn, sentenceParts } from "./turn";

/** Lets every queued promise step run. */
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

describe("one speech queue with the pill's pause (turn.ts)", () => {
  it("a pause starts no new chunk; Resume carries on at the right sentence, each chunk at its place among the answer's sentences", async () => {
    const turn = createAnswerTurn();
    turn.begin(1, "q");
    const said: Array<[string, number]> = [];
    const voice = createProgressiveSpeech({
      speak: async (text, base) => { said.push([text, base]); },
      isCurrent: () => true,
      unpaused: () => turn.unpaused(1),
    });
    voice.update("One. Two. Three");
    await settle();
    expect(said).toEqual([["One. Two.", 0]]);
    turn.pause();
    voice.update("One. Two. Three. Four. Five");
    await settle();
    // paused: "Three. Four." waits, nothing is said
    expect(said).toEqual([["One. Two.", 0]]);
    turn.resume();
    await settle();
    expect(said).toEqual([["One. Two.", 0], ["Three. Four.", 2]]);
    await voice.finish("One. Two. Three. Four. Five.");
    expect(said).toEqual([["One. Two.", 0], ["Three. Four.", 2], ["Five.", 4]]);
  });

  it("a chunk waiting for Resume is never said when the answer is stopped meanwhile", async () => {
    const turn = createAnswerTurn();
    turn.begin(1, "q");
    const said: string[] = [];
    let live = true;
    const voice = createProgressiveSpeech({ speak: async (text) => { said.push(text); }, isCurrent: () => live, unpaused: () => turn.unpaused(1) });
    turn.pause();
    voice.update("One. Two. Three");
    await settle();
    live = false;
    turn.stop([]);
    await settle();
    expect(said).toEqual([]);
  });

  it("Resume after Stop starts where the user stopped hearing, at the sentence index the bubble shows", async () => {
    const turn = createAnswerTurn();
    turn.begin(1, "q");
    const said: Array<[string, number]> = [];
    let live = true;
    let cut!: () => void;
    const voice = createProgressiveSpeech({
      // the second chunk is still being spoken when Stop comes
      speak: (text, base) => { said.push([text, base]); return said.length === 1 ? Promise.resolve() : new Promise<void>((r) => { cut = r; }); },
      isCurrent: () => live,
      unpaused: () => turn.unpaused(1),
    });
    const text = "One. Two. Three. Four. Five.";
    voice.update("One. Two. Three");
    await settle();
    voice.update(text);
    await settle();
    expect(said).toEqual([["One. Two.", 0], ["Three. Four.", 2]]);
    // Stop while "Four." was not heard yet (voice.ts left() says so); "Five." never started
    live = false;
    cut();
    await settle();
    const where = voice.where("Four.");
    expect(where).toEqual({ heard: 3, left: "Four. Five." });
    // the continuation's voice starts after the part heard, and counts from there
    const again: Array<[string, number]> = [];
    const next = createProgressiveSpeech({ speak: async (t, base) => { again.push([t, base]); }, isCurrent: () => true, said: sentenceParts(text).slice(0, where.heard).join("") });
    await next.finish(text + " Six.");
    expect(again).toEqual([["Four. Five. Six.", 3]]);
  });
});

describe("progressive answer voice", () => {
  it.each([",", ";", ":", " - ", " \u2013 ", " \u2014 ", " \uff0d ", "、", "，", "；", "："])("queues the first clause at %s, even in a letter-by-letter stream", async mark => {
    const first = "Open the settings menu" + mark;
    const text = first + " then choose Display, not Sound.";
    const speak = vi.fn(async (_text: string, _base: number) => {});
    const voice = createProgressiveSpeech({ speak, isCurrent: () => true });
    for (let i = 1; i < text.length; i++) { voice.update(text.slice(0, i)); await settle(); }
    expect(speak.mock.calls).toEqual([[first.trim(), 0]]);
    await voice.finish(text + " Confirm.");
    expect(speak.mock.calls.slice(1)).toEqual([["then choose Display, not Sound.", 0], ["Confirm.", 1]]);
  });

  it.each([
    ["First, open the settings menu", ","],
    ['Use a 27" monitor at full scale', ","],
    ["Use a cable 5' in length", ","],
    ["Open the display list and pick '4K, 60 Hz' as the mode", ","],
    ["Open the format list and choose '16:9, wide' for the video", ","],
    ["Open the menu and pick 'round, soft' as the corner style", ","],
    ["Choose the preset named 'tis: green'", ";"],
    ["Choose the preset named 'em; dash'", ","],
    ["Choose the preset named '90s, rock'", ","],
    ["Choose the preset named 'n: don't split, here'", ","],
    ["Choose the preset named 'til - dawn'", ","],
    ["Choose rock 'n' roll for the soundtrack", ","],
    ["Apri l'app delle impostazioni sul computer", ","],
    ['Measure the height at 5\' 10" with the frame', ","],
    ["Use the value of 1,250 or 3.5 GB", ";"],
    ["See the example by Dr. Hill at https://example.org/a;b:c,d", ", "],
    ['Pick the button marked "Open, save; exit: now"', ":"],
    ["Press the button labelled «Open: file, here»", ","],
    ["短い、設定画面を開いてから表示されている項目を順番に確認します", "、"],
  ])("preserves the text inside %s", async (prefix, boundary) => {
    const first = prefix + boundary.trimEnd();
    const stream = prefix + boundary + " continue";
    const speak = vi.fn(async (_text: string, _base: number) => {});
    const voice = createProgressiveSpeech({ speak, isCurrent: () => true });
    for (let i = 1; i <= stream.length; i++) { voice.update(stream.slice(0, i)); await settle(); }
    expect(speak.mock.calls).toEqual([[first, 0]]);
  });

  it.each(["Many PCs from the '90s still run it fine", "The sign says 'tis the season"])(
    "recovers the first clause once an unpaired apostrophe is resolved in %s", async prefix => {
      const text = prefix + ", so keep it. Next.";
      const speak = vi.fn(async (_text: string, _base: number) => {});
      const voice = createProgressiveSpeech({ speak, isCurrent: () => true });
      for (let i = 1; i <= text.length; i++) { voice.update(text.slice(0, i)); await settle(); }
      expect(speak.mock.calls[0]).toEqual([prefix + ",", 0]);
    });

  // Frozen handoff offsets measured by feeding 370cca27 one character per update.
  // Length + 1 denotes finish(). Cloud uses that same boundary; local may speak earlier.
  it.each([
    [78, "Use a 27\" monitor at full scale with the cable plugged in, then open Display. Then choose the scale. Done."],
    [54, "Many PCs from the '90s still run it fine, so keep it. Then update. Done."],
    [27, "Use a 5' cable, then test. Done."],
    [38, "Click \"Save, then close\" in the menu. Now wait."],
    [14, "Press “Apply. Then wait. Finish."],
    [43, "Ask Dr. Hill about version 3.5, then save. Next."],
    [37, "See https://example.org/a,b;c:d now. Then refresh."],
    [38, "Don't change the clock at 9:30. Next."],
    [22, "Nothing to split here"],
    [44, "Apri il menu delle impostazioni, poi salva. Fatto."],
    [35, "Usa il monitor da 27\" e controlla. Poi salva."],
    [26, "Scegli «Apri, poi salva». Conferma."],
    [20, "L'app è già aperta. Continua."],
    [49, "Guarda l’indirizzo https://example.it/a,b prima. Poi chiudi."],
    [33, "Usa il valore 1,25 per la scala. Conferma."],
    [24, "Premi il tasto “Avanti. Poi conferma."],
    [27, "Hai scelto questa opzione? Bene!"],
    [35, "Aggiorna il sistema - poi riavvia. Fatto."],
    [43, "Откройте панель настроек, затем сохраните. Готово."],
    [26, "Выберите «Файл, открыть». Затем сохраните."],
    [30, "В меню «Экран нажмите кнопку. Далее."],
    [38, "Проверьте монитор 27\" перед запуском. Далее."],
    [53, "Перейдите на https://example.ru/a;b. Затем обновите."],
    [39, "Установите масштаб 1,25 и продолжайте. Готово."],
    [12, "Уже готово? Тогда закройте."],
    [47, "Выберите нужный пункт меню: затем подтвердите. Далее."],
    [37, "Нажмите „Сохранить“ и закройте окно. Готово."],
    [42, "Deschide meniul de setări, apoi salvează. Gata."],
    [40, "Alege „Salvare, apoi ieșire” din meniu. Confirmă."],
    [19, "Apasă pe „Afișare. Apoi continuă."],
    [38, "Verifică ora 9:30 înainte de pornire. Continuă."],
    [32, "Monitorul de 27\" este conectat. Acum pornește."],
    [41, "Accesează https://example.ro/a,b:c aici. Continuă."],
    [39, "Folosește valoarea 3.5 pentru scalare. Confirmă."],
    [18, "Ai terminat deja? Continuă!"],
    [47, "Deschide acum meniul principal; apoi salvează. Gata."],
    [22, "設定を開く，次に表示を選ぶ；保存する：完了。"],
    [16, "「表示、詳細」を選んでください。次に進む。"],
    [12, "「設定を開いてください。次の画面です。"],
    [12, "値を3.5に設定します。確認します。"],
    [27, "https://example.jp/a,b を開く。次へ。"],
    [33, "設定画面の表示にあるすべての項目を順番に確認してから、保存します。完了。"],
    [10, "『保存』を押します！完了。"],
    [8, "確認しましたか？次へ。"],
    [12, "27\"の画面を使います。次へ。"],
  ] as const)("keeps the main handoff deadline %i for %s", async (baseline, stream) => {
    for (const sentenceOnly of [false, true]) {
      let at = 0;
      let first: number | undefined;
      const voice = createProgressiveSpeech({ sentenceOnly, isCurrent: () => true, speak: async () => { first ??= at; } });
      for (at = 1; at <= stream.length; at++) {
        voice.update(stream.slice(0, at));
        await Promise.resolve();
      }
      await voice.finish(stream);
      if (sentenceOnly) expect(first).toBe(baseline);
      else expect(first).toBeLessThanOrEqual(baseline);
    }
  });

  it("keeps sentence zero until the rest of the first sentence has played", async () => {
    const turn = createAnswerTurn();
    turn.begin(1, "q");
    let end!: () => void;
    const speak = vi.fn((_text: string, _base: number) => new Promise<void>(resolve => { end = resolve; }));
    const voice = createProgressiveSpeech({ speak, isCurrent: () => true, unpaused: () => turn.unpaused(1) });
    const first = "Open the settings menu,";
    const text = first + " choose Display. Confirm.";
    voice.update(first);
    await settle();
    expect(voice.where(first)).toEqual({ heard: 0, left: first });
    turn.pause();
    const done = voice.finish(text);
    end();
    await settle();
    expect(voice.where("")).toEqual({ heard: 0, left: "choose Display. Confirm." });
    expect(speak.mock.calls).toEqual([[first, 0]]);
    turn.resume();
    await settle();
    expect(voice.where("choose Display.")).toEqual({ heard: 0, left: "choose Display. Confirm." });
    end();
    await settle();
    expect(speak.mock.calls).toEqual([[first, 0], ["choose Display.", 0], ["Confirm.", 1]]);
    end();
    await done;
    expect(voice.where("")).toEqual({ heard: 2, left: "" });
  });

  it("starts the first sentence before the response finishes, without repeating it", async () => {
    const speak = vi.fn(async (_text: string) => {});
    const voice = createProgressiveSpeech({ speak, isCurrent: () => true });
    voice.update("Click Save.");
    await Promise.resolve();
    // the chunk may end inside "Save.txt": the sentence counts once the next word has started
    expect(speak).not.toHaveBeenCalled();
    voice.update("Click Save. Then choose");
    await Promise.resolve();
    expect(speak).toHaveBeenCalledWith("Click Save.", 0);
    await voice.finish("Click Save. Then choose a folder.");
    expect(speak.mock.calls.map(c => c[0])).toEqual(["Click Save.", "Then choose a folder."]);
  });
  it.each([
    ["After the window opens, click", "After the window opens,", "clause"],
    ["Click Save. Then", "Click Save.", "sentence"],
    ["Choose a folder", "Choose a folder", "end"],
  ])("reports the first handoff for %s once", async (text, piece, cut) => {
    const onFirstPiece = vi.fn();
    const voice = createProgressiveSpeech({ speak: async () => {}, onFirstPiece, isCurrent: () => true });
    voice.update(text);
    await voice.finish(text);
    expect(onFirstPiece).toHaveBeenCalledExactlyOnceWith(piece, cut);
  });

  it("serializes audio and discards pending sentences on cancellation", async () => {
    let release!: () => void;
    const speak = vi.fn(() => new Promise<void>(r => { release = r; }));
    const voice = createProgressiveSpeech({ speak, isCurrent: () => true });
    voice.update("First sentence. Second");
    await Promise.resolve();
    voice.update("First sentence. Second sentence.");
    const done = voice.finish("First sentence. Second sentence.");
    voice.cancel(); release(); await done;
    expect(speak).toHaveBeenCalledTimes(1);
  });
  it("never speaks a stale turn or an incomplete visual tag", async () => {
    let current = true;
    const speak = vi.fn(async (_text: string) => {});
    const voice = createProgressiveSpeech({ speak, isCurrent: () => current });
    const screens = [{ index: 1, width: 100, height: 100 }];
    voice.update(parseBuddyAnswer("Click Save [POI", screens).text);
    voice.update(parseBuddyAnswer("Click Save [POINT:50,50:Save:screen1].", screens).text);
    await Promise.resolve();
    current = false;
    await voice.finish("Click Save . Never speak this.");
    expect(speak.mock.calls.flat().join(" ")).not.toMatch(/POINT|POI|Never/);
  });
  it("says the rest of the answer when the final text no longer starts with what was said", async () => {
    const speak = vi.fn(async (_text: string) => {});
    const voice = createProgressiveSpeech({ speak, isCurrent: () => true });
    voice.update("Click [POINT:5,5:Save. Then press");
    await voice.finish("Click now. After that you are done.");
    expect(speak.mock.calls.map(c => c[0])).toEqual(["Click [POINT:5,5:Save.", "After that you are done."]);
  });
  it("keeps split decimals together and flushes text without final punctuation", async () => {
    const speak = vi.fn(async (_text: string) => {});
    const voice = createProgressiveSpeech({ speak, isCurrent: () => true });
    voice.update("Choose version 3.");
    await Promise.resolve();
    expect(speak).not.toHaveBeenCalled();
    await voice.finish("Choose version 3.5 and save");
    expect(speak).toHaveBeenCalledWith("Choose version 3.5 and save", 0);
  });
});
