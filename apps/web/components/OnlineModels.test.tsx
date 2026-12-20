import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { OnlineModels } from "./OnlineModels";

it("each task shows its own model, what was measured for that task, and the safety checks", () => {
  const html = renderToStaticMarkup(<OnlineModels models={[
    { task: "answers", model: "openai/gpt-6-luna" },
    { task: "decisions", model: "google/gemini-3.1-flash-lite" },
    { task: "screen", model: "anthropic/claude-haiku-5.5" },
    { task: "illustration", model: "some/new-model" },
  ]} />);
  const rows = [...html.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g)].map((m) => [m[1], m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()]);
  expect(rows).toEqual([
    ["Answers about the screen", "GPT-6 Luna 10 of 10 test tasks usable, about 2.4 s and $0.00014 each. Safety checks: 12 of 12 passed."],
    // a check covers several talk points, so its time and price are not "each" point's
    ["Following your talk", "Gemini 3.1 Flash Lite 90 of 127 talk points followed correctly. One check of your talk takes about 1.6 s and costs $0.00036. Safety checks: 8 of 12 passed."],
    ["Screen Sense", "Claude Haiku 5.5 Quality not measured yet. Safety checks: 12 of 12 passed."],
    ["Illustrations", "New Model Quality not measured yet. Safety not measured yet."],
  ]);
});
