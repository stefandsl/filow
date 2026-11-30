import { sentenceParts, splitSentences } from "./turn";

// Mask clause marks that belong to a label or address. Keep offsets into the
// original stream, including while a closing quote or the rest of an address is still in flight.
function boundaryText(text: string, sentenceComplete: boolean) {
  // A leading apostrophe in '90s or 'tis can still open a label until the sentence ends.
  // Once complete, exclude those apostrophes only when no closing delimiter follows.
  if (sentenceComplete) {
    let lastClose = -1;
    for (const close of text.matchAll(/'(?=[\s\p{P}]|$)/gu)) lastClose = close.index;
    text = text.replace(/'(?=\p{N}|(?:tis|twas|em|cause|til|round|bout|n)\b)/giu,
      (mark, at: number) => at >= lastClose ? "x" : mark);
  }
  const quotes = /(?<!\p{N})"[^"]*(?:"|$)|“[^”]*(?:”|$)|„[^“”]*(?:[“”]|$)|«[^»]*(?:»|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|(?<![\p{L}\p{N}])'[^]*?(?:'(?=[\s\p{P}]|$)|$)|‘[^’]*(?:’|$)/giu;
  const addresses = /(?:\b[a-z][a-z\d+.-]*:\/\/|\bwww\.|\b[\w-]+(?:\.[\w-]+)+\/)\S*/giu;
  const mask = (part: string) => "x".repeat(part.length);
  function keepEnding(ending: RegExp) {
    return (part: string, at: number) => {
      const tail = /\s/u.test(text[at + part.length] ?? "") ? ending.exec(part)?.[0] ?? "" : "";
      return mask(part.slice(0, part.length - tail.length)) + tail;
    };
  }
  return text.replace(quotes, keepEnding(/[.!?。！？]+["'”’」』»]$/u))
    .replace(addresses, keepEnding(/[,;:、，；：.!?。！？]+$/u));
}

function sentenceBoundaryText(text: string) {
  return text.replace(/\b(?:[a-z]\.){2,}|\b(?:Mrs?|Ms|Dr|Prof|Sr|Jr|St)\./giu, part => "x".repeat(part.length));
}

function firstClauseEnd(text: string, safe: string) {
  for (const match of safe.matchAll(/[,;:、，；：]|(?<=\s)[\u002d\u2013\u2014\uff0d](?=\s)/gu)) {
    const at = match.index;
    const before = text.slice(0, at);
    const next = text[at + 1];
    if (/[\d０-９]$/u.test(before) && (!next || /[\d０-９]/u.test(next))) continue;
    if (match[0] === ":" && (next === "/" || (!next && /\b(?:https?|ftp|file)$/iu.test(before)))) continue;
    // Four spoken words avoid tiny fragments. Scripts without spaces use the letter threshold.
    const letters = before.match(/\p{L}/gu)?.length ?? 0;
    if (letters >= 24) return at + 1;
    if (!/[\p{Script=Kana}\p{Script=Hiragana}\p{Script=Han}]/u.test(before) && before.split(/\s+/u).filter(word => /[\p{L}\p{N}]/u.test(word)).length >= 4) return at + 1;
  }
  return 0;
}

/** Notify the bubble and advance its drawing gate once for each spoken sentence. */
export function reportSpokenSentence(ctx: { spoken?: number; gate?: { spoken: number } } | null,
  index: number, notify: (index: number) => void, release: () => void) {
  if (ctx?.spoken === index) return;
  notify(index);
  if (!ctx) return;
  ctx.spoken = index;
  if (ctx.gate && index > ctx.gate.spoken) {
    ctx.gate.spoken = index;
    release();
  }
}

export type PieceCut = "clause" | "sentence" | "end";

/** Speak completed sentences in order while the model is still producing the answer.
 * The parser supplies plain text; protocol tags and incomplete visual blocks never reach speech.
 * A turn owns its queue: cancellation prevents queued audio from starting after Stop or an error.
 * This is the answer's one speech queue: each chunk is told where its sentences sit in the whole
 * answer (`base`, counted with turn.ts splitSentences, as the pill and the bubble count them), and a
 * paused answer (`unpaused`, turn.ts) starts no new chunk until Resume.
 */
export function createProgressiveSpeech(options: {
  /** Says one chunk. `base`: how many sentences of the answer come before it. */
  speak: (text: string, base: number) => Promise<void>;
  onFirstPiece?: (text: string, cut: PieceCut) => void;
  isCurrent: () => boolean;
  /** Resolves true at once when the answer is not paused, else on Resume; false when it ended meanwhile (turn.ts unpaused). */
  unpaused?: () => Promise<boolean>;
  /** The start of the answer that was already heard (Resume after Stop): the voice carries on after it. */
  said?: string;
  /** Cloud recordings start at the same completed sentence as the original queue. */
  sentenceOnly?: boolean;
}) {
  let committed = options.said ?? "";
  /** Sentences handed to the queue so far, and the ones heard whole. */
  let base = splitSentences(committed).length;
  const firstBase = base;
  let heard = base;
  let inFirstSentence = false;
  /** The latest text given to update(), with the part not yet handed to the queue. */
  let latest = committed;
  /** Chunks queued and not started yet, and the one being spoken (its first sentence's index). */
  type Pending = { text: string; at: number; count: number; taken: boolean };
  const waiting: Pending[] = [];
  let current: { text: string; at: number; count: number } | null = null;
  let cancelled = false;
  let onFirstPiece = options.onFirstPiece;
  let queue = Promise.resolve();
  const live = () => !cancelled && options.isCurrent();
  function push(text: string, cut: PieceCut) {
    const chunk = text.trim();
    if (!chunk) return;
    const at = base;
    const count = splitSentences(chunk).length - Number(cut === "clause");
    base += count;
    const pending = { text: chunk, at, count, taken: false };
    waiting.push(pending);
    queue = queue.then(async () => {
      if (!live() || pending.taken) return;
      // Paused: the next chunk waits for Resume, and never starts when the answer ended meanwhile.
      if (options.unpaused && !(await options.unpaused())) return;
      if (!live()) return;
      waiting.shift();
      pending.taken = true;
      let text = chunk;
      let sentences = count;
      // Never delay or enlarge the first request. Later sentences that arrived while it
      // played can share a request: the desktop synthesizes their pieces ahead of playback,
      // instead of restarting synthesis only after each preceding sentence has finished.
      // Newlines preserve sentence counts even for list items without punctuation. Stay
      // inside the desktop's 4000-character text limit, including the inserted separators.
      while (at !== firstBase && waiting.length && text.length + 1 + waiting[0].text.length <= 4000) {
        const next = waiting.shift()!;
        next.taken = true;
        text += "\n" + next.text;
        sentences += next.count;
      }
      current = { text, at, count: sentences };
      onFirstPiece?.(text, cut);
      onFirstPiece = undefined;
      await options.speak(text, at);
      // Cut by a stop: `current` stays, where() asks the voice how far into it the user heard.
      if (!live()) return;
      heard = at + sentences;
      current = null;
    });
    // Attach immediately: a failed voice must not become an unhandled rejection while reading.
    void queue.catch(() => {});
  }
  /** `more`: the model already wrote something after `text` that is not shown (moreFollows). */
  function update(text: string, final = false, more = false) {
    if (!live()) return;
    latest = text;
    if (!text.startsWith(committed)) {
      // The parser rewrote something already said (a tag the model closed late). Mid-answer, wait.
      // At the end say what is left: the rest of the answer must never be dropped in silence.
      if (!final) return;
      let same = 0;
      while (same < committed.length && committed[same] === text[same]) same++;
      const gap = text.slice(same).search(/\s/);
      committed = text;
      if (gap >= 0) push(text.slice(same + gap), "end");
      return;
    }
    let rest = text.slice(committed.length);
    const first = !committed && !options.sentenceOnly;
    if (first) {
      // An unclosed label can guard a clause mark only within this sentence.
      const stop = sentenceBoundaryText(rest).search(/[.!?…]["'”’»)]*(?=\s)|[。！？\n]/u);
      const end = firstClauseEnd(rest, boundaryText(stop < 0 ? rest : rest.slice(0, stop), final || stop >= 0));
      if (end) {
        push(rest.slice(0, end), "clause");
        committed += rest.slice(0, end);
        rest = rest.slice(end);
        inFirstSentence = true;
      }
    }
    let end = final ? rest.length : 0;
    if (!final) {
      // A full stop that only ends the network chunk is not a sentence end yet ("example." + "com",
      // "Wait." + ".."): Latin punctuation counts once the next word has started. 。！？ end at once.
      for (const match of rest.matchAll(/[.!?。！？]+["'”’)]*(?=\s|[\u3000-\u9fff])|[\u3002\uff01\uff1f]+[\u201d\u2019\u300d\u300f\uff09]*/gu)) {
        const before = rest.slice(0, match.index + 1);
        // A decimal or common title may arrive split across network chunks.
        if (match[0] === "." && /(?:\d|\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St)|\b[A-Z])\.$/i.test(before)) continue;
        end = match.index + match[0].length;
      }
      // The text ends in a full stop and the model has moved on (a line break, a tag or a picture's
      // block being written): the sentence is over, it must not wait for the whole picture.
      const tail = more ? /[.!?]+["'”’)]*$/u.exec(rest) : null;
      if (tail && !(tail[0] === "." && /(?:\d|\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St)|\b[A-Z])\.$/i.test(rest))) end = rest.length;
    }
    if (!end) return;
    const complete = rest.slice(0, end);
    committed += complete;
    const cut = final ? "end" : "sentence";
    if (inFirstSentence) {
      const [second, ...later] = sentenceParts(complete);
      if (second) push(second, cut);
      if (later.length) push(later.join(""), cut);
      inFirstSentence = false;
    } else push(complete, cut);
  }
  return {
    update,
    finish(text: string) { update(text, true); return queue; },
    cancel() { cancelled = true; },
    /**
     * How far the user heard the answer, for a Resume after Stop: `heard` sentences whole, and the
     * text not heard yet (`left`). `chunkLeft`: what the voice did not say of the chunk it was on
     * (voice.ts left()).
     */
    where(chunkLeft: string): { heard: number; left: string } {
      const rest = latest.startsWith(committed) ? latest.slice(committed.length) : "";
      const tail = [...waiting.map((p) => p.text), rest].map((s) => s.trim()).filter(Boolean);
      if (!current) return { heard, left: tail.join(" ") };
      const unsaid = chunkLeft.trim();
      return { heard: current.at + Math.min(current.count, splitSentences(current.text).length - splitSentences(unsaid).length), left: [unsaid, ...tail].filter(Boolean).join(" ") };
    },
  };
}
export type ProgressiveSpeech = ReturnType<typeof createProgressiveSpeech>;

/**
 * True when the streamed answer `raw` already goes on after its shown `text`: white space, or
 * something the parser holds back (a tag or a model3d/drawing2d block still being written). A full
 * stop at the end of `text` is then a finished sentence, not the middle of "example.com".
 */
export function moreFollows(raw: string, text: string): boolean {
  return text !== "" && !raw.endsWith(text.slice(-12));
}
