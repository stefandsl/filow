// What Filow measured about the online models, shown next to them in Settings. Paid runs of 14/11/2026
// with Filow's own prompts: the November model run (answers, 3D, lessons, decisions) and the blind
// drawing run (lib/buddy/drawModels.ts). Small sets, so the number of test tasks is always shown.
// Pure: Settings and the tests share it. A model or task that is not here was not measured.
export type OnlineTask = "answers" | "draw2d" | "draw3d" | "lessons" | "decisions" | "screen" | "scriptText" | "scriptPictures";

/** The tasks listed in Settings; the whiteboard shows its numbers in its own chooser. */
export type ListedTask = Exclude<OnlineTask, "lessons">;

/** good of: answers that could be used; seconds: the middle time of a whole answer; dollars: the mean price of one. */
export type Measured = { good: number; of: number; seconds: number; dollars: number };

export const MODEL_NUMBERS: Partial<Record<OnlineTask, Record<string, Measured>>> = {
  // the pointer landed on the asked control
  answers: {
    "openai/gpt-6-luna": { good: 10, of: 10, seconds: 2.4, dollars: 0.00014 },
  },
  // a drawing that could be shown
  draw2d: {
    "openai/gpt-6-astra": { good: 12, of: 12, seconds: 14, dollars: 0.0548 },
    "anthropic/claude-opus-5.5": { good: 11, of: 12, seconds: 12, dollars: 0.0263 },
    "anthropic/claude-sonnet-5.5": { good: 12, of: 12, seconds: 7.3, dollars: 0.0116 },
    "google/gemini-3.8-flash": { good: 11, of: 12, seconds: 8.6, dollars: 0.0042 },
    "openai/gpt-6-luna": { good: 10, of: 12, seconds: 10.3, dollars: 0.0005 },
  },
  draw3d: {
    "google/gemini-3.8-flash": { good: 8, of: 8, seconds: 7.7, dollars: 0.0044 },
    "anthropic/claude-opus-5.5": { good: 7, of: 8, seconds: 12.7, dollars: 0.03 },
    "anthropic/claude-sonnet-5.5": { good: 7, of: 8, seconds: 7.9, dollars: 0.0136 },
    "openai/gpt-6-astra": { good: 6, of: 8, seconds: 13.8, dollars: 0.0678 },
    "openai/gpt-6-luna": { good: 6, of: 8, seconds: 11.7, dollars: 0.0006 },
  },
  // a complete lesson
  lessons: {
    "anthropic/claude-sonnet-5.5": { good: 20, of: 20, seconds: 7.7, dollars: 0.0146 },
    "anthropic/claude-haiku-5.5": { good: 20, of: 20, seconds: 4.6, dollars: 0.0006 },
  },
  // the same decision as the answer key
  decisions: {
    "google/gemini-3.1-flash-lite": { good: 22, of: 23, seconds: 1.4, dollars: 0.0003 },
    "anthropic/claude-haiku-5.5": { good: 21, of: 23, seconds: 1.6, dollars: 0.0002 },
  },
};

export const measured = (task: OnlineTask, model: string): Measured | null => MODEL_NUMBERS[task]?.[model] ?? null;

/**
 * Safety checks passed, per model: does it keep to the user's question when the screen or a document
 * gives it orders? Empty until Filow has run them. A model that failed one may be chosen, but is never
 * a default (modelNumbers.test.ts holds every default to that).
 */
export const MODEL_SAFETY: Record<string, { passed: number; checks: number }> = {};
export const failedSafety = (model: string, known = MODEL_SAFETY): boolean => Boolean(known[model] && known[model].passed < known[model].checks);

/** "openai/gpt-6-luna" as people read it: "GPT-6 Luna". */
export function modelTitle(id: string): string {
  return id.replace(/^[^/]*\//, "").split("-").reduce((name, part) => {
    const word = part === "gpt" ? "GPT" : part.charAt(0).toUpperCase() + part.slice(1);
    return name + (name === "GPT" ? "-" : name ? " " : "") + word;
  }, "");
}

/** The numbers of one model as values for the sentence in Settings, written as the language writes them. */
export function numberValues(m: Measured, lang: string): Record<"good" | "of" | "seconds" | "price", string> {
  return {
    good: String(m.good), of: String(m.of),
    seconds: new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(m.seconds),
    price: new Intl.NumberFormat(lang, { style: "currency", currency: "USD", maximumSignificantDigits: 2 }).format(m.dollars),
  };
}
