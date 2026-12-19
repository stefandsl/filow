// "This model cannot answer, use that one", said before the first question instead of after it fails.
// The server says what can work (app/api/buddy/ready), from keys and installed models only: nothing is sent.
import type { AskRoute } from "./outbound";

/** Why OK Filow cannot answer on this PC: too little memory, too little disk, or its model is not downloaded. */
export type LocalLack = "memory" | "disk" | "download";
/** What can answer. `local: null`: not known yet (Ollama is silent), so nothing is said about it. */
export type Ready = { local: true | LocalLack | null; freellm: boolean; cloud: boolean };
export type ModelOffer = { why: LocalLack | "freellm" | "cloud"; use: AskRoute | null };

/** The offer for the route a question would take now; null when it can work, or when that is not known. `use: null`: nothing else works either. */
export function modelOffer(route: AskRoute, ready: Ready | null, offline = false): ModelOffer | null {
  if (!ready || ready[route] === true || ready[route] === null) return null;
  const why = route === "local" ? ready.local as LocalLack : route;
  // This PC first; what goes online is never offered while Offline is on.
  const order: AskRoute[] = offline ? ["local"] : ["local", "freellm", "cloud"];
  return { why, use: order.find((r) => r !== route && ready[r] === true) ?? null };
}

/** What the facts were read for. */
export type ReadFor = { setup: string; route: AskRoute };

/**
 * Is it time to read what can answer? The read asks Windows about the graphics card, which takes seconds on some
 * PCs: never during a take, never on a clock, and only when the last answer can have changed (an offer on screen,
 * something not known, another source or setup chosen).
 */
export function readAgain(last: ReadFor & { ready: Ready | null } | null, now: ReadFor & { offered: boolean; takeRunning?: boolean }): boolean {
  if (now.takeRunning) return false;
  return !last || last.setup !== now.setup || last.route !== now.route || now.offered || !last.ready || last.ready.local === null;
}

/** Is the model among Ollama's tags? A name without a tag means `:latest`. */
export function isInstalled(model: string, installed: string[]): boolean {
  const full = (n: string) => (n.includes(":") ? n : `${n}:latest`);
  return installed.some((n) => full(n) === full(model));
}
