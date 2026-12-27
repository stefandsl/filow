"use client";
// The answer bubble next to the pointer (docs/okfilow/BUBBLE.md): the whole answer, always. It grows
// to half the screen's height and scrolls inside itself beyond that; nothing is ever cut with an
// ellipsis. A close button for the mouse; the keyboard closes it with Esc (the desktop shell's hook),
// because the overlay window never takes the keyboard from the app in use.
import { Fragment, useLayoutEffect, useRef, type ReactNode, type Ref, type UIEvent } from "react";
import { observeBubbleSize } from "@/lib/buddy/bubble-size";
import type { OkFilowMode } from "@/lib/buddy/bridge";
import { sentenceParts } from "@/lib/buddy/turn";
import { answerPieces } from "@/lib/buddy/answer-format";
import type { OkfKey } from "@/lib/buddy/text";
import { FilowMark } from "./filow-mark";
import { CopyAnswer } from "./copy-answer";

type T = (k: OkfKey) => string;
const BARS = [0.55, 0.85, 1, 0.8, 0.5];

/** An answer (or an error, or a note) is in the bubble: it holds still for the pointer and can be closed. Not while listening (that is the waveform, or a dictation's words) nor while the microphone opens (that is "Opening the microphone…"). */
export const answerInBubble = (mode: OkFilowMode, text: string, stopped: boolean): boolean => mode !== "listening" && mode !== "opening" && (Boolean(text) || stopped);
/** The close button is there once the text is whole (while it is still being written, a closed bubble would only come back with the next words). */
export const bubbleClosable = (mode: OkFilowMode, text: string, stopped: boolean): boolean => mode !== "thinking" && answerInBubble(mode, text, stopped);

/** A sentence with the formatting the model wrote (lib/buddy/answer-format.ts): never a link. Plain text stays a plain string. */
function formatted(body: string, lineStart: boolean): ReactNode {
  const pieces = answerPieces(body, lineStart);
  if (pieces.length === 1 && !pieces[0].kind) return pieces[0].text;
  return pieces.map((p, k) => (p.kind === "strong" ? <strong key={k}>{p.text}</strong> : p.kind === "em" ? <em key={k}>{p.text}</em> : p.kind === "code" ? <code key={k}>{p.text}</code> : <Fragment key={k}>{p.text}</Fragment>));
}

/** Marks the text's room when more text lies below what is in view (the last line then fades out instead of being cut in half). */
export function markMore(box: HTMLElement | null) {
  if (box) box.dataset.more = box.scrollHeight - box.scrollTop - box.clientHeight > 2 ? "1" : "0";
}

export function AnswerBubble({ mode, text, stopped, shown, level = 0, spoken = -1, t, onClose, bubbleRef, textRef, width, grips }: {
  mode: OkFilowMode;
  text: string;
  /** The answer on screen was stopped by the user. */
  stopped: boolean;
  /** On screen (the display with the pointer, and not closed). */
  shown: boolean;
  /** The microphone's level while listening, 0 to 1. */
  level?: number;
  /** The sentence the voice is on (-1: none). */
  spoken?: number;
  t: T;
  onClose: () => void;
  bubbleRef?: Ref<HTMLDivElement>;
  textRef?: Ref<HTMLDivElement>;
  /** The width the user gave it (lib/buddy/layout-move.ts); its words reflow. */
  width?: number;
  /** Its drag handle and resize grip (components/okfilow/move-grips.tsx), for an answer on screen. */
  grips?: ReactNode;
}) {
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const inner = content.current;
    const outer = inner?.parentElement;
    if (!inner || !outer) return;
    return observeBubbleSize(inner, outer);
  }, []);
  // Each monitor has an overlay. Keep live words in overlay state for a monitor change,
  // and only lay them out on the monitor that displays the listening bubble.
  const listening = mode === "listening";
  const showContent = !listening || shown;
  const answer = answerInBubble(mode, text, stopped);
  return (
    <div
      ref={bubbleRef}
      className={"okf-bubble" + (shown ? "" : " okf-hidden") + (mode === "error" ? " okf-bubble--error" : "") + (answer ? " okf-bubble--answer" : "")}
      role="group"
      aria-label="OK Filow"
      data-testid="okf-bubble"
      style={{ width: width ? `${width}px` : undefined, maxWidth: width ? "calc(100vw - 16px)" : undefined }}
    >
      <div ref={content} className="okf-bubble-content" style={{ width: width ? `${Math.max(120, width - 28)}px` : text.length > 40 ? "min(352px, calc(100vw - 44px))" : undefined, maxWidth: width ? "none" : undefined }}>
      {listening && shown && (
        <span className="okf-wave" aria-hidden>{BARS.map((b, i) => <i key={i} style={{ height: `${4 + Math.round(level * b * 18)}px` }} />)}</span>
      )}
      {mode === "thinking" && <span className="okf-spin" aria-hidden />}
      {showContent && answer && <FilowMark className="okf-bubble-mark" />}
      {showContent && (text || stopped) && (
        <div className="okf-bubble-body">
          {/* Every sentence is here, whole: the room scrolls, the text is never cut. (The panel holds the same answer for screen readers.) */}
          {text && (
            <div ref={textRef} className="okf-text" aria-hidden data-testid="okf-bubble-text" onScroll={(e: UIEvent<HTMLDivElement>) => markMore(e.currentTarget)}>
              {listening ? text : sentenceParts(text).map((part, i, parts) => {
                // The spacing after a sentence stays outside its span, so the mark on the spoken sentence ends with its last letter.
                const body = part.trimEnd();
                return <Fragment key={i}><span data-s={i} className={i === spoken ? "okf-said" : undefined}>{formatted(body, i === 0 || parts[i - 1].endsWith("\n"))}</span>{part.slice(body.length)}</Fragment>;
              })}
            </div>
          )}
          {/* What was said stays, marked: the user stopped it, nothing went wrong. */}
          {stopped && <span className="okf-bubble-stopped">{t("stopped")}</span>}
        </div>
      )}
      {bubbleClosable(mode, text, stopped) && <CopyAnswer text={text} t={t} icon className="okf-bubble-btn okf-bubble-copy" tabIndex={shown ? 0 : -1} />}
      {bubbleClosable(mode, text, stopped) && (
        <button type="button" className="okf-bubble-btn okf-bubble-close" data-testid="okf-bubble-close" aria-label={t("closeAnswer")} title={`${t("closeAnswer")} (Esc)`} tabIndex={shown ? 0 : -1} onClick={onClose}>
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" /></svg>
        </button>
      )}
      {grips}
      </div>
    </div>
  );
}
