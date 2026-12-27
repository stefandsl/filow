import { describe, expect, it } from "vitest";
import { answerPieces } from "./answer-format";

const p = (s: string, lineStart = false) => answerPieces(s, lineStart);

describe("answerPieces: the formatting a model wrote, never a link", () => {
  it("plain text is one plain piece, unchanged", () => {
    expect(p("Open the File menu.")).toEqual([{ text: "Open the File menu." }]);
    expect(p("")).toEqual([]);
  });
  it("bold, italic and code", () => {
    expect(p("Click **Export** now.")).toEqual([{ text: "Click " }, { text: "Export", kind: "strong" }, { text: " now." }]);
    expect(p("Click __Export__.")).toEqual([{ text: "Click " }, { text: "Export", kind: "strong" }, { text: "." }]);
    expect(p("It is *very* fast and _quite_ new.")).toEqual([
      { text: "It is " }, { text: "very", kind: "em" }, { text: " fast and " }, { text: "quite", kind: "em" }, { text: " new." },
    ]);
    expect(p("Run `npm test` first.")).toEqual([{ text: "Run " }, { text: "npm test", kind: "code" }, { text: " first." }]);
    expect(p("**Save `a.txt` now**")).toEqual([{ text: "Save ", kind: "strong" }, { text: "a.txt", kind: "code" }, { text: " now", kind: "strong" }]);
  });
  it("a link is the plain words and the address, never a link; a bare address stays as written", () => {
    expect(p("See [the guide](https://example.com/g).")).toEqual([{ text: "See the guide (https://example.com/g)." }]);
    expect(p("See [https://example.com](https://example.com).")).toEqual([{ text: "See https://example.com." }]);
    expect(p("Go to <https://example.com/x>.")).toEqual([{ text: "Go to https://example.com/x." }]);
    expect(p("Go to https://example.com/a_b_c now.")).toEqual([{ text: "Go to https://example.com/a_b_c now." }]);
  });
  it("a mark without its partner, or inside a word or a sum, stays as written", () => {
    for (const s of ["2 * 3 * 4 = 24", "Use snake_case_name here.", "**open and never closed", "a ** b", "x*y*z", "Cost is 5*", "`unclosed code", "Open C:\\_tmp_\\x now.", "See https://x.com/_foo_/bar here.", "Edit __init__.py first.", "Run a.__b__ ok."])
      expect(p(s), s).toEqual([{ text: s }]);
  });
  it("a heading mark or a list mark counts only at the start of a line", () => {
    expect(p("## Steps", true)).toEqual([{ text: "Steps", kind: "strong" }]);
    expect(p("- Open the menu.", true)).toEqual([{ text: "• Open the menu." }]);
    expect(p("* Open **File**.", true)).toEqual([{ text: "• Open " }, { text: "File", kind: "strong" }, { text: "." }]);
    expect(p("- Open the menu.", false)).toEqual([{ text: "- Open the menu." }]);
    expect(p("#hashtag", true)).toEqual([{ text: "#hashtag" }]);
    expect(p("-5 degrees", true)).toEqual([{ text: "-5 degrees" }]);
  });
  it("other scripts: marks around Japanese and Cyrillic words", () => {
    expect(p("**保存**を押す")).toEqual([{ text: "保存", kind: "strong" }, { text: "を押す" }]);
    expect(p("Нажмите *Файл*.")).toEqual([{ text: "Нажмите " }, { text: "Файл", kind: "em" }, { text: "." }]);
  });
});
