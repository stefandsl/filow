import type { OkFilowCapture } from "./bridge";
import { requestLanguage } from "./lang";

export type SpokenPicture = { abort: AbortController; shot?: OkFilowCapture; /** Puts the model's priority back, once. */ restore?: () => void; restored?: Promise<unknown> };

/** A caret is shown for about 530 ms and hidden for as long: two captures this far apart see it change. */
export const STILL_MS = 550;
const KEEP_MS = 60_000;
const NORMAL_MS = 50;

/** Only the hold of the question key: the shortcut toggle and the buttons send no key purpose. */
export const questionHold = (press?: { purpose?: string }) => press?.purpose === "talk";

/** The language the next answer will most likely use: the last question's, else that of text with no language of its own. */
export const pictureLanguage = (last: string | null, uiLanguage: string) => last ?? requestLanguage("", uiLanguage) ?? "en";

/** The same screens outside the taskbar, pixel for pixel (byte for byte where no digest was made). An aborted read costs more than no read, so nothing is tolerated. */
export function sameCapture(a: OkFilowCapture, b: OkFilowCapture) {
  return !a.userInk && !b.userInk && !a.marked.length && !b.marked.length && a.images.length > 0
    && JSON.stringify([a.still ?? a.images, a.screens, a.displays]) === JSON.stringify([b.still ?? b.images, b.screens, b.displays]);
}

/** The one early picture of the panel. */
export function createSpokenPictures() {
  const pictures = {
    current: null as SpokenPicture | null,
    /** The last held question, whose priority stays low until its screen is captured. */
    speaking: null as SpokenPicture | null,
    cancel() {
      pictures.speaking?.restore?.();
      pictures.current?.abort.abort();
      pictures.current = null;
    },
    /** A recording starts: the last picture goes, and only a held question key gets a new one. */
    begin(why: string, held: boolean): SpokenPicture | null {
      pictures.cancel();
      if (why === "talk" && held) pictures.current = pictures.speaking = { abort: new AbortController() };
      return pictures.current;
    },
    /** The keys are up: a picture not yet known to be still is not waited for. */
    released() {
      if (pictures.current?.shot) return;
      pictures.current?.abort.abort();
      pictures.current = null;
    },
    /** Before an answer is asked for: the priority that was just put back is waited for, for a moment only. */
    async normal() {
      const restored = pictures.speaking?.restored;
      if (!restored) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([restored, new Promise<void>(resolve => { timer = setTimeout(resolve, NORMAL_MS); })]);
      clearTimeout(timer);
    },
    /** A question starts. One that was not spoken with this picture (typed, phone, wake) cancels it; one of this
     * recording (`speaking`) keeps the priority low until its screen is captured, also without a picture. */
    asked(early?: SpokenPicture | null, speaking?: SpokenPicture | null) {
      if (early) return;
      if (!speaking) return pictures.cancel();
      pictures.current?.abort.abort();
      pictures.current = null;
    },
  };
  return pictures;
}

/** The comparison at release: the early picture is dropped here, and its read goes on only when nothing changed.
 * The question then carries the early pixels, which are the ones already read. */
export function settlePicture(preview: SpokenPicture, shot?: OkFilowCapture) {
  const same = !!preview.shot && !!shot && sameCapture(preview.shot, shot);
  if (same) shot!.images = preview.shot!.images;
  delete preview.shot;
  if (!same) preview.abort.abort();
}

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    const done = () => { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}

export async function startSpokenPicture(preview: SpokenPicture, maySee: () => boolean, eligible: () => Promise<boolean>,
  capture: () => Promise<OkFilowCapture>, send: (shot: OkFilowCapture) => Promise<void>,
  priority: (low: boolean) => Promise<unknown> | undefined = () => undefined) {
  const { signal } = preview.abort;
  const active = () => !signal.aborted && maySee();
  const usable = (shot: OkFilowCapture) => !shot.userInk && !shot.marked.length && shot.images.length > 0;
  /** The picture of a screen that stood still, or nothing. */
  const still = async () => {
    const started = Date.now();
    const first = await capture();
    if (!active() || !usable(first)) return;
    await pause(Math.max(0, STILL_MS - (Date.now() - started)), signal);
    if (!active()) return;
    return sameCapture(first, await capture()) && active() ? first : undefined;
  };
  try {
    if (!active() || !await eligible() || !active()) return;
    // Down before the read, so that the model leaves the processor to the recognizer and to the capture at release; up again once that is taken.
    const quiet = Promise.resolve(priority(true)).catch(() => 0);
    preview.restore = () => {
      delete preview.restore;
      preview.restored = Promise.resolve(priority(false)).catch(() => 0);
    };
    const expiry = setTimeout(() => { preview.restore?.(); if (preview.shot) preview.abort.abort(); }, KEEP_MS);
    signal.addEventListener("abort", () => { if (!preview.restore) clearTimeout(expiry); delete preview.shot; }, { once: true });
    preview.shot = await still();
    await quiet;
    if (preview.shot && active()) await send(preview.shot);

  } catch {
    // Capture, authorization and runner availability are checked again by the ordinary question.
    delete preview.shot;
    preview.restore?.();
  }
}
