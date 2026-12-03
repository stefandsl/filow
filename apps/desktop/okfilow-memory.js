// OK Filow's opt-in memory (docs/okfilow/MEMORY.md): a few short preferences and facts the user said
// about themselves, kept in one JSON file in the app profile on this PC and never synced. Off by
// default. Every rule about what may be kept lives here, at the door of the file, whatever proposed it.
//
// The approach follows grokbot-clone (MIT, server/src/agent/memory.ts at 7ee6a7e; the idea only, no
// code copied): extract at most a few facts after an answer, recall by shared words.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const FILE = "okfilow-memory.json";
/** At most this many facts are kept; the oldest go first. */
const MAX_FACTS = 100;
/** At most this many new facts from one answer. */
const MAX_NEW = 3;
/** At most this many facts go with one question. */
const MAX_RECALL = 5;
/** A fact longer than this is not short: it is not kept (never cut, a cut fact may say something else). */
const MAX_LEN = 140;
/** "answer": how the user wants answers (goes with every question). "me": something about the user (goes when it shares words with the question). */
const KINDS = ["answer", "me"];

// Letters and digits of any script: \b knows only ASCII, so the word edges are written out.
// word(): whole words. stem(): words that start so (Russian endings vary).
const word = (body) => `(?<![\\p{L}\\p{N}])(?:${body})(?![\\p{L}\\p{N}])`;
const stem = (body) => `(?<![\\p{L}\\p{N}])(?:${body})`;
const any = (...parts) => new RegExp(parts.join("|"), "iu");

/** Passwords, codes and keys, in the five languages: a question that names one teaches nothing. */
const SECRET = any(word("pass(?:word|phrase|code)s?|pwd|pins?|pin-?code|otp|tokens?|api ?keys?|secrets?|credentials?|parolă|parola mea|parolei|codul pin|codice pin|пин|пин-?код"), stem("парол|токен"), "パスワード|暗証");
/** Four digits or more in a row (spaces, dots or dashes between them too): ids, phone, card and account numbers, dates. */
const NUMBER = /\d(?:[\s.\-/]?\d){3,}/u;
/** A word that mixes letters and two digits or more (AB12CD, x9k2): codes and ids. */
const CODE = /(?=[\p{L}\p{N}]*\p{L})(?=[\p{L}\p{N}]*\p{N}[\p{L}\p{N}]*\p{N})[\p{L}\p{N}]{4,}/u;
/** Addresses: e-mail, web links, site names. Nothing from a web page or an inbox is kept. */
const ADDRESS = /@|https?:|www\.|[\p{L}\p{N}-]+\.(?:com|net|org|io|ai|app|dev|it|ru|ro|jp|eu|uk|de|fr|edu|gov)(?![\p{L}\p{N}])/iu;
/** Other people: a fact names only the user. Family, work and friends, in the five languages. */
const OTHERS = any(
  word("wife|husband|partner|boss|manager|colleagues?|coworkers?|friends?|sons?|daughters?|mother|father|mom|dad|brothers?|sisters?|clients?|customers?|neighbou?rs?|kids?|children|" +
    "moglie|marito|colleg[ahi]e?|amic[oaie]|figli[oa]?|madre|padre|mamma|papà|fratell[oi]|sorell[ae]|client[ei]|vicin[oaie]|" +
    "soți[ae]|soțul|șef(?:ul|a)?|coleg[aiu]?|colegii|prieten[aiu]?|prietenii|fiul|fiica|mama|tata|frate|fratele|sora|clientul|vecin[aiu]?|" +
    "жена|жены|жене|жену|муж|мужа|мужу|друг|друга|друзья|друзей"),
  stem("начальни|коллег|подруг|сын|доч|мать|матер(?:и|ью)|отец|отц|мам[аыуе]|пап[аыуе]|брат|сестр|клиент|сосед"),
);
const OTHERS_JA = /同僚|上司|妻|夫[がはの]|主人|旦那|友達|友人|息子|娘|母親|父親|お母|お父|兄|弟|姉|妹|顧客|お客|隣人|彼女|彼氏|彼[がはの]/u;
// What a message states is read clause by clause, from the clause's first words: an imperative about the
// answer, or a sentence the user starts with themselves. Everything else is a question or a request.
const from = (...parts) => new RegExp("^(?:" + parts.join("|") + ")(?![\\p{L}\\p{N}])", "iu");
/** Words before the point: politeness, joining words, "from now on", "always". */
const LEAD = new RegExp("^(?:(?:and|but|so|also|well|please|ok|okay|hey|hi|filow|remember(?: that| to)?|from now on|in (?:the )?future|every time|always|never|next time|" +
  "e|ed|ma|allora|per favore|ciao|ricorda(?:ti)?(?: che| di)?|d['’]ora in (?:poi|avanti)|in futuro|ogni volta|sempre|" +
  "și|si|dar|te rog|ține minte(?: că)?|de acum(?: înainte| încolo)?|în viitor|mereu|întotdeauna|" +
  "а|и|но|пожалуйста|запомни(?: что)?|отныне|впредь|всегда|каждый раз) )+", "iu");
const LEAD_JA = /^(?:今後は?|これからは?|いつも|常に|毎回)/u;
/** "Could you answer in ...?", "I want you to ...": a wish in another form. */
const POLITE = /^(?:(?:can|could|would|will) you|you (?:can|may|should)|i(?:['’]d| would)? (?:want|like|prefer|need) you to|puoi|potresti|vorrei che|poți|ai putea(?: să)?|можешь|можете) /iu;
/** How a wish about the answers starts. What it wishes must be a MANNER. */
const OPEN = from(
  "answer|reply|respond|speak|talk|write|be|keep|use|give me|i(?:['’]d| would)? (?:prefer|like|want)|short|brief|simple|long|shorter|longer|simpler",
  "rispondi(?:mi)?|parla(?:mi)?|scrivi|usa|dammi|sii|risposte|preferisco|voglio|vorrei",
  "r[ăa]spunde(?:-mi)?|vorbe[sș]te(?:-mi)?|scrie|folose[sș]te|fii|răspunsuri|prefer|vreau",
  "отвеча(?:й|йте)|ответь|говори|пиши|используй|будь|(?:короткие|краткие|простые) ответы|(?:я )?(?:предпочитаю|хочу)",
);
/** The ways of answering that can be wished for: language, length, tone, form. Nothing else is one. */
const MANNER = any(
  word("short|shorter|brief|briefly|concise|concisely|shortly|simple|simpler|simply|plain|easy|long|longer|detail|detailed|details|clear|clearly|slow|slowly|slower|fast|faster|formal|formally|informal|polite|politely|friendly|bullets?|bullet points|lists?|numbered|examples?|english|italian|romanian|russian|japanese|spanish|french|german|portuguese|chinese"),
  word("brev[ei]|brevemente|cort[aeio]|conciso|semplic[ei]|semplicemente|lung[aohei]+|dettagli[oat]*|chiar[oa]|chiaramente|lentamente|piano|veloce|formale|gentile|elench?[io]|list[ae]|esempi|poche parole|inglese|italiano|rumeno|russo|giapponese|spagnolo|francese|tedesco"),
  word("scurt[eăi]*|pe scurt|concis|simpl[ue]|lung[iă]?|detaliat|detalii|clar|rar|lent|încet|repede|formal|politicos|list[eăa]|exemple|puține cuvinte|englez[aeă]|român[aeă]|rus[aă]|italian[aeă]|japonez[aă]|românește|englezește|italienește"),
  stem("кратк|коротк|короче|прост|подробн|медленн|быстр|формальн|вежлив|спис(?:к|ок)|пример|по-русски|по-английски|по-итальянски|по-румынски|по-японски|русск|английск|итальянск|другом формате"),
);
/** A thing on the screen, "this one", or a moment: the wish is about this request only. */
const HERE = any(
  word("this|that|these|those|here|screen|slides?|pages?|columns?|rows?|cells?|tables?|charts?|formulas?|emails?|messages?|documents?|files?|buttons?|questions? (?:one|two|three|four|five|\\d+)|when|if|until|tomorrow|today|now|later|back"),
  word("quest[oaie]|quell[oaie]|qui|schermo|diapositiv[ae]|slide|pagin[ae]|colonn[ae]|rig[ah]e?|cell[ae]|tabell[ae]|grafic[oi]|formul[ae]|email|messaggi[oi]|document[oi]|file|fatturato|quando|se|domani|oggi|adesso|dopo"),
  word("acest|această|acesta|aceasta|aici|ecran|slide|pagin[aă]|coloan[aăe]|tabel|grafic|formul[aăe]|email|mesaj|document|când|dacă|mâine|azi|acum"),
  stem("эт(?:от|а|о|у|и|ом|ой)(?![\\p{L}])|здесь|экран|слайд|страниц|столб|строк|ячейк|таблиц|график|формул|письм|документ|вопрос|завтра|сегодня|сейчас"),
);
const NAMED = /^(?:(?:call me|address me as|chiamami|называй(?:те)? меня|зови меня)(?: [\p{L}'’.-]+){1,3}|(?:[Ss]pune|[Zz]i)-mi \p{Lu}[\p{L}'’.-]*(?: \p{Lu}[\p{L}'’.-]*)?)$/u;
const NAMED_I = /^(?:call me|address me as|chiamami|называй(?:те)? меня|зови меня)/iu;
const ENDS_JA = "(?:ください|下さい|ほしい|欲しい|ね|よ)*$";
const WISH_JA = new RegExp(
  "^[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}ーA-Za-z・]{1,12}と呼んで" + ENDS_JA +
  "|^(?:もっと|もう少し|なるべく)?(?:短く|簡潔に|簡単に|詳しく|丁寧に|ゆっくり|(?:[\\p{Script=Han}]{1,4}|[\\p{Script=Katakana}ー]{2,8})語で|箇条書きで)(?:答えて|回答して|返事して|話して|説明して)" + ENDS_JA +
  "|^(?:短い|簡潔な|簡単な)(?:答え|回答)が(?:好き|いい)", "u");
const wish = (part) => !HERE.test(part) && (NAMED_I.test(part) ? NAMED.test(part[0].toLowerCase() + part.slice(1)) : NAMED.test(part) || (OPEN.test(part) && MANNER.test(part))) || WISH_JA.test(part);
/** A sentence the user starts with themselves. */
const SELF = from(
  "i|i['’](?:m|ve|ll|d)|my|we|our",
  "io|sono|ho|mi (?:piace|piacciono|chiamo|interessa|occupo)|(?:il|la|i|le|lo) (?:mi[oae]|miei|nostr[oaie])|mi[oa]|non (?:mangio|bevo|uso|parlo|sono|ho)|lavoro|insegno|studio|uso|preparo|abito|vivo|parlo|preferisco|mangio|scrivo",
  "eu|sunt|am|îmi (?:place|plac)|mă (?:numesc|ocup|cheamă)|[\\p{L}]+ (?:mea|meu|mei|mele)|nu (?:mănânc|beau|folosesc|vorbesc|sunt|am)|lucrez|predau|studiez|folosesc|locuiesc|vorbesc|prefer|scriu",
  "я|мо[йяеёи]|мы|наш[аеи]?|у меня|меня зовут|мне (?:нравится|нравятся|интересно)|преподаю|работаю|живу|учу|учусь|предпочитаю|использую|не ем|не пью|пишу",
);
const SELF_JA = /^(?:私|わたし|僕|ぼく|俺|自分)[はがのも]|(?:住んで|働いて|教えて|勉強して|使って)(?:います|いる)$/u;
/** Said of oneself, but only about this moment. */
const NOW = from(
  "i(?:['’]m| am) (?:looking|trying|searching|stuck|lost|seeing|getting)",
  "i(?:['’]d| would)? (?:want|need|like|wanted) (?:to|you|a|an|the|my|this|that|help|some)|i(?:['’]d| would) like|i (?:can ?not|can['’]t|don['’]t|do not|didn['’]t|couldn['’]t) (?:find|see (?:the|my|a|an|any|this|that|it)|know|understand|get)|i (?:see|wonder|forgot|forget|always forget|lost)|my question",
  "(?:io )?(?:sto cercando|non (?:trovo|vedo|capisco|so)|voglio|vorrei|ho bisogno|ho perso|ho dimenticato)|la mia domanda",
  "(?:eu )?(?:caut|nu (?:găsesc|văd|înțeleg|știu)|vreau|aș vrea|am nevoie|am pierdut|am uitat)|întrebarea mea",
  "(?:я )?(?:ищу|не (?:вижу|могу|понимаю|знаю|нахожу)|хочу|хотел[аи]?|забыл[аи]?|потерял[аи]?)|мне (?:нужн[\\p{L}]*|надо)|мой вопрос",
);
/** Where a question starts inside a sentence the user starts with themselves. */
const ASKS = new RegExp("(?<![\\p{L}\\p{N}])(?:what|which|where|when|why|whose|how|whether|cosa|quale|quali|dove|quando|perché|ce|care|unde|când|что|какой|какая|какое|какие|где|когда|почему|сколько)(?![\\p{L}\\p{N}])", "iu");
const ASKS_JA = /[?？]|か$|(?:たい|たいです|見せて|教えて|開いて|探して|追加して|直して|作って|説明して|ください|見つかりません)$/u;
/** Words too common to tell two texts apart. */
const STOP = new Set(("the and for are you your with that this from have has was were will would can could should into about what when where which who how why not all any some more most very just also than then them they their there here our out use used using user users answer answers answering please want wants like likes " +
  "che per con una uno del della delle dei degli gli non sono come quando dove cosa questo questa quello quella anche più molto mio mia miei mie tuo tua suo sua alla alle allo agli nel nella nelle sul sulla utente risposta risposte rispondi voglio vorrei " +
  "это как что для его она они мне мой моя мои твой ваш при над под без или уже еще ещё так тоже очень пожалуйста ответ ответы отвечай хочу пользователь " +
  "care este sunt pentru din cum unde când ceea acest această meu mea mei tău tale lui fie sau mai foarte răspuns răspunsuri răspunde vreau utilizatorul").split(/\s+/));

const clean = (s) => String(s ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
/** The words of a text that carry its meaning; text with no spaces (Japanese) is read two characters at a time. */
function words(text) {
  const s = clean(text).toLowerCase();
  const out = new Set();
  for (const w of s.match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(w)) {
      const chars = [...w];
      for (let i = 0; i + 1 < chars.length; i++) out.add(chars[i] + chars[i + 1]);
    } else if ([...w].length >= 3 && !STOP.has(w)) out.add(w);
  }
  return out;
}
const shared = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n; };

/**
 * The part of a message that tells something about the user ("me") or how to answer ("answer").
 * Whatever a model proposes, a question or a one-off request states nothing: from a message without a
 * statement no fact may be kept (packaged 0.9.48 kept "The revenue column shows ..." from a question).
 */
function stated(question, kind) {
  const out = [];
  // "I teach physics and I prefer answers as lists": a joined part that states something is its own clause.
  const text = clean(question).replace(/ (?:and|but|e|ed|ma|și|si|dar|и|но|а) (?=([^.,;:!?。、！？]*))/giu, (joint, rest) => {
    const part = clean(rest).replace(LEAD, "");
    return wish(part) || SELF.test(part) ? ", " : joint;
  });
  for (const [, body, end] of text.matchAll(/([^.,;:!?。、！？]+)([.,;:!?。、！？]*)/gu)) {
    let part = clean(body).replace(LEAD, "").replace(LEAD_JA, "");
    const polite = part.replace(POLITE, "").replace(LEAD, "");
    const asked = /[?？]/.test(end);
    if (wish(polite) && (!asked || polite !== part)) out.push(polite);
    else if (kind !== "answer" && !asked && (SELF.test(part) && !NOW.test(part) || SELF_JA.test(part) && !ASKS_JA.test(part))) {
      const asks = ASKS.exec(part);
      part = clean(asks ? part.slice(0, asks.index) : part);
      if (part) out.push(part);
    }
  }
  return out.join(" ");
}

/** Why a proposed fact may not be kept (null: it may). Each rule is tested on its own (okfilow-memory.test.ts). */
function refusal(text, question, kind = "me") {
  const t = clean(text);
  if (!t) return "empty";
  if ([...t].length > MAX_LEN) return "long";
  if (SECRET.test(t)) return "secret";
  if (NUMBER.test(t) || CODE.test(t)) return "number";
  if (ADDRESS.test(t)) return "address";
  if (OTHERS.test(t) || OTHERS_JA.test(t)) return "others";
  // Only what the user said: a fact whose words are mostly not in the question came from somewhere
  // else (the screen, a web page, the model's own answer), or repeats a question. At least half of them
  // must be in what the user stated.
  const own = words(t);
  if (!own.size || shared(own, words(stated(question, kind))) * 2 < own.size) return "unsaid";
  return null;
}

/** The question as it is kept next to its facts: short, with numbers, codes and addresses masked. */
function provenance(question) {
  return [...clean(question).replace(/\S*@\S*|https?:\/\/\S+|www\.\S+/giu, "…").replace(new RegExp(ADDRESS.source, "giu"), "…").replace(new RegExp(NUMBER.source, "gu"), "…").replace(new RegExp(CODE.source, "gu"), "…")].slice(0, 160).join("");
}
const key = (text) => [...words(text)].sort().join(" ") || clean(text).toLowerCase();

/**
 * The facts of one answer that may be kept: at most MAX_NEW, each short, none already known. A
 * question that names a password or a code teaches nothing at all.
 */
function keepFacts(question, proposed, known = [], now = new Date()) {
  const q = clean(question);
  if (!q || SECRET.test(q) || !Array.isArray(proposed)) return [];
  const seen = new Set(known.map((f) => key(f.text)));
  const out = [];
  for (const p of proposed) {
    if (out.length >= MAX_NEW) break;
    const kind = p && KINDS.includes(p.kind) ? p.kind : "me";
    const text = clean(p && typeof p === "object" ? p.text : p);
    if (refusal(text, q, kind) || seen.has(key(text))) continue;
    seen.add(key(text));
    out.push({ id: crypto.randomUUID(), kind, text, at: now.toISOString(), question: provenance(q) });
  }
  return out;
}

/**
 * The facts that go with a question: how the user wants answers first (always, newest first), then
 * facts about the user that share the most words with it; at most MAX_RECALL in all.
 */
function recall(question, facts) {
  const q = words(question);
  // A fact about how to answer goes with every question: one that an older version kept from a plain
  // question is left out (it stays in the list in Settings). A cut or masked question proves nothing.
  const whole = (s) => s && [...s].length < 160 && !s.includes("…");
  const style = facts.filter((f) => f.kind === "answer" && !(whole(f.question) && refusal(f.text, f.question, "answer") === "unsaid")).reverse();
  const about = facts
    .filter((f) => f.kind !== "answer")
    .map((f, i) => ({ f, i, n: shared(words(f.text), q) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || b.i - a.i)
    .map((x) => x.f);
  return [...style.slice(0, 2), ...about, ...style.slice(2)].slice(0, MAX_RECALL);
}

const valid = (f) => f && typeof f === "object" && typeof f.id === "string" && typeof f.text === "string" && KINDS.includes(f.kind) && typeof f.at === "string";

/** The file in the app profile (`userData`). Nothing here reaches the network. */
function createMemory(userData) {
  const file = path.join(userData, FILE);
  // Before a write (strict): only a missing file means "no facts"; a file that cannot be read or parsed
  // now throws, so remove() and learn() never replace the facts on disk with a partial list.
  const load = (strict) => {
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      return Array.isArray(data?.facts) ? data.facts.filter(valid).map((f) => ({ id: f.id, kind: f.kind, text: f.text, at: f.at, question: String(f.question ?? "") })) : [];
    } catch (e) {
      if (strict && e?.code !== "ENOENT") throw e;
      return [];
    }
  };
  const read = () => load(false);
  const clear = () => {
    for (const f of [file, `${file}.tmp`]) fs.rmSync(f, { force: true });
    return [];
  };
  const write = (facts) => {
    if (!facts.length) return clear();
    fs.mkdirSync(userData, { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify({ version: 1, facts }, null, 1));
    fs.renameSync(`${file}.tmp`, file);
    return facts;
  };
  return {
    file,
    list: read,
    /** Off: nothing is read for a question. */
    recall: (enabled, question) => (enabled === true ? recall(String(question ?? ""), read()) : []),
    /** Off: nothing is kept. Returns the facts kept now. */
    learn(enabled, question, proposed) {
      if (enabled !== true) return [];
      const known = load(true);
      const kept = keepFacts(question, proposed, known);
      if (kept.length) write([...known, ...kept].slice(-MAX_FACTS));
      return kept;
    },
    /** Deletes one fact from the file; returns what is left. */
    remove: (id) => write(load(true).filter((f) => f.id !== id)),
    /** Deletes the file. */
    clear,
  };
}

module.exports = { createMemory, keepFacts, recall, refusal, stated, words, MAX_NEW, MAX_RECALL, MAX_LEN, FILE };
