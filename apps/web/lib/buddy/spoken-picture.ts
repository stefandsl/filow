import type { OkFilowCapture } from "./bridge";

export type SpokenPicture = { abort: AbortController; shot?: OkFilowCapture };

export async function startSpokenPicture(preview: SpokenPicture, maySee: () => boolean, eligible: () => Promise<boolean>,
  capture: () => Promise<OkFilowCapture>, send: (shot: OkFilowCapture) => Promise<void>) {
  const active = () => !preview.abort.signal.aborted && maySee();
  try {
    if (!active() || !await eligible() || !active()) return;
    const shot = await capture();
    if (!active() || shot.userInk || shot.marked.length || !shot.images.length) return;
    preview.shot = shot;
    await send(shot);
  } catch {
    // Capture, authorization and runner availability are checked again by the ordinary question.
    delete preview.shot;
  }
}
