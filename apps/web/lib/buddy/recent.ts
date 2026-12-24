import type { BuddyTurn } from "./prompt";

/** How many of the presenter's last questions the panel lists. */
export const RECENT_MAX = 3;

/**
 * The presenter's last questions, newest first, for "Ask again" (idea from freefall's Recent list, MIT):
 * never a phone's question, blank ones left out, spaces tidied, and a question asked twice listed once,
 * where it was last asked.
 */
export function recentQuestions(history: BuddyTurn[], max = RECENT_MAX): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (let i = history.length - 1; i >= 0 && out.length < max; i--) {
    const turn = history[i];
    if (turn.role !== "user" || turn.source === "phone") continue;
    const q = turn.text.replace(/\s+/g, " ").trim();
    const key = q.toLocaleLowerCase();
    if (!q || seen.has(key)) continue;
    seen.add(key);
    out.push(q);
  }
  return out;
}
