// Where the visuals of an answer go on screen, once the whole answer is in (the OK Filow panel's ask).
// Pure, so it is unit tested: the panel only shows what these return.
import { pointToDisplay, type BuddyCard, type BuddyMark, type BuddyPoint } from "./prompt";
import { markTarget, type ElementRect, type PlainRect } from "./snap";

type Display = { index: number; bounds: { x: number; y: number; width: number; height: number } };
export type ScreenPoint = { x: number; y: number; label: string };

/**
 * The pointer's stops. The user's own ink anchor wins (with visuals on); else the model's points on
 * their displays. With no point but a pen mark, the pointer flies to what the first mark names, or to
 * the mark itself; `keepOff` is then that thing's box, for the labels and the pointer to keep off.
 */
export function answerPoints(o: {
  anchor?: { x: number; y: number } | null;
  visuals: boolean;
  points: BuddyPoint[];
  /** The model's marks before they were placed: only whether there were any counts. */
  marks: BuddyMark[];
  /** The same marks placed on the displays (snapMarks). */
  drawn: BuddyMark[];
  displays: Display[];
  rects: ElementRect[];
  target: string;
}): { points: ScreenPoint[]; keepOff: PlainRect | null } {
  const mapped: ScreenPoint[] = o.anchor && o.visuals ? [{ ...o.anchor, label: o.target }] : o.points.flatMap((p) => {
    const d = o.displays.find((x) => x.index === p.screen);
    return d ? [{ ...pointToDisplay(p, d.bounds), label: p.label }] : [];
  });
  let keepOff: PlainRect | null = null;
  // A pen tag can be the model's only visual. Fly to the same object the pen describes.
  if (!mapped.length && o.marks.length) {
    const mark = o.drawn[0];
    const display = mark && o.displays.find((d) => d.index === mark.screen);
    if (mark && display) {
      const element = markTarget(mark, o.rects, display.bounds);
      const box = element ?? (mark.kind === "box" ? {
        left: Math.min(mark.x1, mark.x2), right: Math.max(mark.x1, mark.x2),
        top: Math.min(mark.y1, mark.y2), bottom: Math.max(mark.y1, mark.y2),
      } : null);
      const at = box ? { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }
        : mark.kind === "circle" ? { x: mark.x, y: mark.y }
        : mark.kind === "underline" ? { x: (mark.x1 + mark.x2) / 2, y: mark.y - 4 }
        : { x: mark.x2, y: mark.y2 };
      keepOff = box;
      mapped.push({ ...at, label: mark.label || element?.name || o.target });
    }
  }
  return { points: mapped, keepOff };
}

export type PlacedCard = { x: number; y: number; title: string; text: string; photo: string };

/**
 * The cards on their displays (a card on a display that is gone is dropped), each with the subject
 * its picture would be looked up by (`lookup`, "" for none) and our own SVG drawing as its picture.
 */
export function placeCards(cards: BuddyCard[], displays: Display[]): Array<{ lookup: string; card: PlacedCard }> {
  return cards.flatMap((c) => {
    const d = displays.find((x) => x.index === c.screen);
    if (!d) return [];
    const at = pointToDisplay({ x: c.x, y: c.y, label: "", screen: c.screen }, d.bounds);
    return [{ lookup: c.photo, card: { ...at, title: c.title, text: c.text, photo: c.svg ? `data:image/svg+xml;base64,${btoa(c.svg)}` : "" } }];
  });
}

/** The middle of the display under the cursor (else the first display), where pictures and the slide open. */
export function mediaCenter(screens: Array<{ index: number; cursor?: boolean }>, displays: Display[]): { x: number; y: number } {
  const where = displays.find((d) => d.index === (screens.find((x) => x.cursor)?.index ?? 1)) ?? displays[0];
  return where ? { x: Math.round(where.bounds.x + where.bounds.width / 2), y: Math.round(where.bounds.y + where.bounds.height / 2) } : { x: 0, y: 0 };
}
