// Every drawn label, card and answer starts with Filow's own mark, so a model cannot draw words that pass
// for a message of Windows or of another app (idea from freefall, MIT).
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { okfText } from "@/lib/buddy/text";
import { AnswerBubble } from "./bubble";
import { MarksLayer } from "./marks-layer";
import { MediaLayer } from "./media-layer";

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const read = (rel: string) => fs.readFileSync(path.join(here, rel), "utf8").replace(/\r\n/g, "\n");
const t = okfText("en");
const noop = () => {};
const MARK = 'data-filow-mark=""';
const g = globalThis as { window?: unknown };
afterEach(() => { delete g.window; });

describe("Filow's mark on what the overlay draws", () => {
  it("a label starts with the mark, before its words, also when the words imitate Windows", () => {
    g.window = { innerWidth: 1280, innerHeight: 800 };
    const html = renderToStaticMarkup(
      <MarksLayer sets={[{ id: 1, list: [{ kind: "circle", x: 400, y: 300, r: 40, label: "Windows Security" } as never] }]} avoid={() => []} />,
    );
    const label = html.slice(html.indexOf('class="okf-mark-label"'));
    expect(label).toContain(MARK);
    expect(label.indexOf(MARK)).toBeLessThan(label.indexOf("Windows Security"));
  });

  it("a label's width counts the mark and its gap, so placement keeps the label whole", () => {
    const layer = read("marks-layer.tsx");
    expect(layer).toContain("Math.ceil(w) + FILOW_MARK_PX + MARK_GAP + LABEL_PAD_X * 2");
    const css = read("../../app/okfilow/okfilow.css");
    const at = css.indexOf("\n.okf-mark-label {");
    expect(css.slice(at, css.indexOf("}", at))).toContain("gap: 5px");
    expect(layer).toContain("const MARK_GAP = 5;");
  });

  it("the mark inside a label is filled: the pen strokes' rule (fill: none) does not empty it", () => {
    const css = read("../../app/okfilow/okfilow.css");
    expect(css).toContain(".okf-mark path, .okf-mark line { fill: none;");
    expect(css).toContain(".okf-mark .okf-filow-mark path, .okf-filow-mark path { fill: currentColor; stroke: none; }");
  });

  it("an answer, an error and a stopped answer carry the mark; listening and thinking do not", () => {
    const bubble = (mode: "speaking" | "error" | "listening" | "thinking", text: string, stopped = false) =>
      renderToStaticMarkup(<AnswerBubble mode={mode} text={text} stopped={stopped} shown t={t} onClose={noop} />);
    expect(bubble("speaking", "Click Save.")).toContain(MARK);
    expect(bubble("error", "No answer.")).toContain(MARK);
    expect(bubble("speaking", "", true)).toContain(MARK);
    expect(bubble("listening", "hello")).not.toContain(MARK);
    expect(bubble("thinking", "")).not.toContain(MARK);
    // words that are still arriving are an answer already: they carry the mark
    expect(bubble("thinking", "Click")).toContain(MARK);
    const html = bubble("speaking", "Your password expired.");
    expect(html.indexOf(MARK)).toBeLessThan(html.indexOf("Your password expired."));
  });

  it("every card starts with a Filow line above its title", () => {
    const cards = read("cards-layer.tsx");
    const from = cards.indexOf('<span className="okf-card-from" aria-hidden><FilowMark />Filow</span>');
    expect(from).toBeGreaterThan(0);
    expect(from).toBeLessThan(cards.indexOf("{c.title && <strong>"));
  });

  it("the pointer's label (the model's words) starts with the mark", () => {
    const page = read("../../app/okfilow/overlay/page.tsx");
    expect(page).toContain('<span ref={labelEl} className="okf-label"><FilowMark /><span className="okf-label-text">{label}</span></span>');
    // the flight docks the label by its width: the mark and gap count, and an empty label is measured as shown
    expect(page).toContain("Math.min(260, shownLabel.length * 8.5 + 22 + FILOW_MARK_PX + 5)");
    expect(page).toContain("setLabel(shownLabel);");
    expect(read("../../app/okfilow/okfilow.css")).toMatch(/\n\.okf-label \{[^}]*gap: 5px;/);
  });

  it("a slide (the model's title and points) starts with the mark before its title", () => {
    const html = renderToStaticMarkup(
      <MediaLayer show={{ x: 100, y: 100, gallery: [], slide: { title: "Windows Update", points: ["Restart now"], media: [] } }} avoid={() => []} t={t} />,
    );
    expect(html).toContain(MARK);
    expect(html.indexOf(MARK)).toBeLessThan(html.indexOf("Windows Update"));
  });
});
