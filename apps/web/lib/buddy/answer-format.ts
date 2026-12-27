/**
 * The light formatting a model sometimes writes despite the prompt (bold, italic, code, a heading, a list
 * mark, a link), shown as formatting in the answer bubble instead of raw marks. Idea from freefall's answer
 * card (DrawLayer.swift, MIT: github.com/walidboulanouar/freefall). Never a live link: `[text](url)` becomes
 * the plain words "text (url)", so the address stays readable and copyable but nothing opens in one click.
 * A mark without its partner stays as written ("2 * 3", "snake_case", "**open").
 */
export type Piece = { text: string; kind?: "strong" | "em" | "code" };

// One inline token at a time, earliest first: **bold**, __bold__, `code`, [text](url), <url>, *italic*, _italic_.
// Italic needs a non-space just inside each mark and no letter or digit just outside (so "2 * 3" and
// "snake_case_name" stay as they are); underscores in a path, an address or a name like __init__.py stay too.
const INLINE = /\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*|(?<![\p{L}\p{N}_./\\])__(?=\S)([\s\S]+?)(?<=\S)__(?![\p{L}\p{N}_]|\.[\p{L}\p{N}])|`([^`\n]+)`|\[([^\]\n]+)\]\(([^()\s]+)\)|<(https?:\/\/[^>\s]+)>|(?<![\p{L}\p{N}*])\*(?=[^\s*])([^*\n]+?)(?<=[^\s*])\*(?![\p{L}\p{N}*])|(?<![\p{L}\p{N}_/\\])_(?=[^\s_])([^_\n]+?)(?<=[^\s_])_(?![\p{L}\p{N}_/\\])/gu;

function inline(text: string, kind?: "strong" | "em"): Piece[] {
  const out: Piece[] = [];
  const plain = (t: string) => {
    if (!t) return;
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += t;
    else out.push(kind ? { text: t, kind } : { text: t });
  };
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    plain(text.slice(at, m.index));
    at = m.index + m[0].length;
    const [, b1, b2, code, label, url, auto, i1, i2] = m;
    if (b1 ?? b2) out.push(...inline((b1 ?? b2)!, "strong"));
    else if (i1 ?? i2) out.push(...inline((i1 ?? i2)!, kind ?? "em"));
    else if (code) out.push({ text: code, kind: "code" });
    else if (label) plain(label.trim() === url ? url : `${label} (${url})`);
    else if (auto) plain(auto);
  }
  plain(text.slice(at));
  return out;
}

/**
 * One sentence of the answer as formatted pieces. `lineStart`: the sentence begins a line, so a heading
 * mark ("## ") makes it bold and a list mark ("- ", "* ", "+ ") becomes "• ". Plain text: one plain piece.
 */
export function answerPieces(sentence: string, lineStart: boolean): Piece[] {
  let text = sentence;
  let kind: "strong" | undefined;
  if (lineStart) {
    const lead = text.match(/^\s*/)![0];
    const rest = text.slice(lead.length);
    const heading = rest.match(/^#{1,6}[ \t]+/);
    const bullet = rest.match(/^[-*+•][ \t]+/);
    if (heading) { text = lead + rest.slice(heading[0].length); kind = "strong"; }
    else if (bullet) text = lead + "• " + rest.slice(bullet[0].length);
  }
  return inline(text, kind);
}
