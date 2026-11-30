import type { OkFilowBridge, OkFilowCapture } from "@/lib/buddy/bridge";

type BeginQuestion = OkFilowBridge["beginQuestion"];
type PendingWindow = ReturnType<BeginQuestion> | undefined;

export function panelMarkWindow(captures: boolean, continuing: boolean, last: { current: PendingWindow }, begin?: BeginQuestion) {
  if (!captures) return undefined;
  if (!continuing) last.current = begin?.();
  return last.current;
}

export function panelInkStatus(shot: Pick<OkFilowCapture, "userInk" | "inkOffScreen">) {
  return shot.userInk ? "usingMark" : shot.inkOffScreen ? "markOffScreen" : null;
}
