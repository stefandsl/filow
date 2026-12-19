// OK Filow listening helpers: pure, unit tested (buddy.test.ts).

/** One highlighter stroke the user drew while asking, on the 0-1000 grid of a screen. */
export type MarkedStroke = { screen: number; points: Array<[number, number]> };

/** Bounding box of each stroke, in words the model can use alongside the marked screenshot. */
export function describeMarked(marked: MarkedStroke[]): string {
  const boxes = marked
    .filter((m) => m.points.length > 1)
    .map((m) => {
      const xs = m.points.map((p) => p[0]);
      const ys = m.points.map((p) => p[1]);
      const c = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
      return `screen${m.screen} from ${c(Math.min(...xs))},${c(Math.min(...ys))} to ${c(Math.max(...xs))},${c(Math.max(...ys))}`;
    });
  if (!boxes.length) return "";
  return `(While asking I marked this with a highlighter, drawn in the screenshot: ${boxes.join("; ")}, on the 0-1000 grid. "This" or "here" means the marked area.)`;
}

/** Speech starts this far above the room, and goes on (a soft last word) while it stays this far above it. */
const OPEN = 2.5;
const KEEP = 1.9;
/** Speech rises and falls by more than this factor within a second; a fan or a hum does not. */
const STEADY = 2;
/** The same for a whole stretch that is judged afterwards; smaller, for the soft speaker (measured on replayed speech). */
const VARIES = 1.5;
/** A sound from before the first quiet moment must last this long to be a question: the wake words may still ring. */
const TAIL_MS = 700;

/**
 * End-of-utterance detection for hands-free mode: speech is a level above `threshold` and above the
 * room; once the user has spoken for at least `minSpeechMs`, `silenceMs` of quiet ends the question.
 *
 * The room is the lowest level heard, drifting up slowly. When it turns out to be lower than thought
 * (the user spoke from the first instant, so their voice was taken for the room), the readings so far
 * are judged again. A sound that starts during the question and stays (a fan) is never quiet: it ends
 * the question too, once it has been steady and well below the speech for `silenceMs`. That last idea
 * comes from freefall (MIT, audio/vad.py); the code is our own.
 */
export function createVad(o: { threshold?: number; silenceMs?: number; minSpeechMs?: number; maxMs?: number } = {}) {
  const threshold = o.threshold ?? 0.06;
  const silenceMs = o.silenceMs ?? 1100;
  const minSpeechMs = o.minSpeechMs ?? 300;
  const maxMs = o.maxMs ?? 30_000;
  let start = -1;
  let speechStart = -1;
  let lastVoice = -1;
  let peak = 0; // the loudest of the speech
  let room = -1;
  let steady = { since: -1, low: 0, high: 0 }; // the running stretch of even sound below the speech
  let readings: Array<{ level: number; now: number }> = []; // the last `maxMs`

  const judgeAgain = () => {
    const open = readings.findIndex((r) => r.level >= Math.max(threshold, room * OPEN));
    const voiced = open < 0 ? [] : readings.slice(open).filter((r) => r.level >= Math.max(threshold, room * KEEP));
    const levels = voiced.map((r) => r.level);
    if (!voiced.length) return;
    // Not speech: the tail of the wake words, or a fan that was switched off.
    if (speechStart < 0 && (voiced[voiced.length - 1].now - voiced[0].now < TAIL_MS || Math.max(...levels) < Math.min(...levels) * VARIES)) return;
    if (speechStart < 0) speechStart = voiced[0].now;
    lastVoice = Math.max(lastVoice, voiced[voiced.length - 1].now);
    peak = Math.max(peak, ...levels);
  };

  return {
    /** Feed one level reading (0..1) at time `now` ms; true when the question is over. */
    push(level: number, now: number): boolean {
      if (start < 0) start = now;
      if (room < 0) room = level;
      if (level < room) {
        room = level;
        judgeAgain();
      }
      const gate = Math.max(threshold, room * (speechStart < 0 ? OPEN : KEEP));
      // Learn the room only from quiet moments, so speech does not raise its own bar.
      if (level < gate) room = room * 0.97 + level * 0.03;
      readings.push({ level, now });
      if (readings[0].now < now - maxMs) readings = readings.slice(1);
      if (level >= gate) {
        if (speechStart < 0) speechStart = now;
        peak = Math.max(peak, level);
        const low = Math.min(steady.low, level);
        const high = Math.max(steady.high, level);
        if (level * STEADY > peak) steady.since = -1; // as loud as the speech
        else if (steady.since < 0 || high > low * STEADY) steady = { since: now, low: level, high: level };
        else steady = { ...steady, low, high };
        if (steady.since >= 0 && now - steady.since >= silenceMs) return lastVoice - speechStart >= minSpeechMs;
        lastVoice = now;
      }
      if (speechStart >= 0 && lastVoice - speechStart >= minSpeechMs && now - lastVoice >= silenceMs) return true;
      return speechStart >= 0 && now - start >= maxMs;
    },
    get heardSpeech() { return speechStart >= 0; },
  };
}

/** Draws the user's strokes onto a JPEG data URL, so the model sees exactly what was marked. */
export async function burnStrokes(dataUrl: string, strokes: MarkedStroke[], color: string): Promise<string> {
  if (!strokes.length || typeof document === "undefined") return dataUrl;
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const g = canvas.getContext("2d");
  if (!g) return dataUrl;
  g.drawImage(img, 0, 0);
  g.strokeStyle = color;
  g.globalAlpha = 0.7;
  g.lineWidth = Math.max(4, canvas.width / 220);
  g.lineCap = "round";
  g.lineJoin = "round";
  for (const s of strokes) {
    g.beginPath();
    s.points.forEach(([x, y], i) => {
      const px = (x / 1000) * canvas.width;
      const py = (y / 1000) * canvas.height;
      if (i) g.lineTo(px, py);
      else g.moveTo(px, py);
    });
    g.stroke();
  }
  return canvas.toDataURL("image/jpeg", 0.75);
}
