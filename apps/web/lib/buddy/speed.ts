/**
 * How fast the last answers came, stage by stage, for the panel's "Answer speed" bars (idea from freefall's
 * History window with a time bar per stage, MIT). Numbers and fixed words only: never the question or the
 * answer. Kept on this PC (localStorage), the last SPEED_MAX answers.
 */
export const SPEED_KEY = "okfilow.speed.v1";
export const SPEED_MAX = 10;
/** The stages, in order: hearing the question, looking at the screen, the model's first word, the first sound or text. */
export const STAGES = ["listen", "look", "think", "reply"] as const;
export type Stage = (typeof STAGES)[number];
const KINDS = ["voice", "typed"] as const;
const ENDS = ["done", "stopped", "superseded", "error"] as const;
export type SpeedRecord = { at: number; kind: (typeof KINDS)[number]; end: (typeof ENDS)[number]; stages: Partial<Record<Stage, number>>; first: number | null };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * One answer's stages from its marks (wall times, ms): each stage runs from the last mark seen to its own.
 * A missing mark gives its time to the next stage; a mark earlier than the last one seen is left out.
 * null for an end that is not an answer (an agent, the whiteboard, a dismissed notice) or with no start.
 */
export function speedRecord(tm: { kind: string; marks: Record<string, number> }, end: string): SpeedRecord | null {
  if (!(ENDS as readonly string[]).includes(end) || !(KINDS as readonly string[]).includes(tm.kind)) return null;
  const m = tm.marks;
  const start = tm.kind === "voice" ? num(m.release) : num(m.asked);
  if (start === null) return null;
  const points: Array<[Stage, number | null]> = [["listen", num(m.heard)], ["look", num(m.captured)], ["think", num(m.firstToken)], ["reply", num(m.voice) ?? num(m.text)]];
  const stages: Partial<Record<Stage, number>> = {};
  let last = start;
  for (const [stage, at] of points) {
    if (at === null || at < last) continue;
    stages[stage] = Math.round(at - last);
    last = at;
  }
  const reply = points[3][1];
  return { at: Math.round(start), kind: tm.kind as SpeedRecord["kind"], end: end as SpeedRecord["end"], stages, first: reply !== null && reply >= start ? Math.round(reply - start) : null };
}

/** A record read back from storage, checked field by field; anything else is dropped. */
function checked(v: unknown): SpeedRecord | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const at = num(r.at);
  if (at === null || !(KINDS as readonly unknown[]).includes(r.kind) || !(ENDS as readonly unknown[]).includes(r.end)) return null;
  const stages: Partial<Record<Stage, number>> = {};
  const given = r.stages && typeof r.stages === "object" ? (r.stages as Record<string, unknown>) : {};
  for (const s of STAGES) { const n = num(given[s]); if (n !== null && n >= 0) stages[s] = n; }
  const first = num(r.first);
  return { at, kind: r.kind as SpeedRecord["kind"], end: r.end as SpeedRecord["end"], stages, first: first !== null && first >= 0 ? first : null };
}

let cache: SpeedRecord[] | null = null;
const listeners = new Set<() => void>();
/** The kept answers, newest first; the same array until they change. */
export function readSpeed(): SpeedRecord[] {
  if (cache) return cache;
  try {
    const v = JSON.parse(localStorage.getItem(SPEED_KEY) || "[]");
    cache = Array.isArray(v) ? v.map(checked).filter((r): r is SpeedRecord => r !== null).slice(0, SPEED_MAX) : [];
  } catch { cache = []; }
  return cache;
}
export const noSpeed = (): SpeedRecord[] => EMPTY;
const EMPTY: SpeedRecord[] = [];
export function subscribeSpeed(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
function keep(next: SpeedRecord[]) {
  cache = next;
  try { localStorage.setItem(SPEED_KEY, JSON.stringify(next)); } catch { /* storage off: memory only */ }
  listeners.forEach((fn) => fn());
}
export function rememberSpeed(r: SpeedRecord) {
  keep([r, ...readSpeed()].slice(0, SPEED_MAX));
}
/** Forgets the kept answers ("Forget this conversation"). `forget` false: only read them again from storage. */
export function clearSpeed(forget = true) {
  if (forget) keep([]);
  else { cache = null; listeners.forEach((fn) => fn()); }
}
