"use client";
// The answer's Copy button, in the panel and in the bubble. The idea comes from freefall
// (github.com/walidboulanouar/freefall, MIT); the code is Filow's own. Pages have no clipboard
// permission (apps/desktop/page-permissions.js), so the desktop shell writes the clipboard
// (okfilow:copyAnswer). The button says "Copied" for a moment, and nothing changes when the shell refused.
import { useEffect, useRef, useState } from "react";
import { okFilowBridge } from "@/lib/buddy/bridge";
import type { OkfKey } from "@/lib/buddy/text";

export const COPIED_MS = 1500;

export function CopyAnswer({ text, t, icon = false, className, tabIndex }: {
  text: string;
  t: (k: OkfKey) => string;
  /** The bubble's round icon button; else a text button (the panel). */
  icon?: boolean;
  className?: string;
  tabIndex?: number;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // A new answer is not copied yet.
  useEffect(() => { setCopied(false); clearTimeout(timer.current); }, [text]);
  const copyAnswer = okFilowBridge()?.copyAnswer;
  if (!copyAnswer || !text.trim()) return null;
  const copy = async () => {
    const ok = await copyAnswer(text).catch(() => false);
    if (!ok) return;
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };
  const label = t(copied ? "copied" : "copyAnswer");
  return (
    <button type="button" className={className} data-testid="okf-copy-answer" data-copied={copied ? "1" : undefined} aria-label={label} title={label} tabIndex={tabIndex} onClick={() => void copy()}>
      {!icon ? t(copied ? "copied" : "copy") : copied
        ? <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden><path d="M2.2 6.4l2.4 2.4 5.2-5.6" /></svg>
        : <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden><rect x="4" y="4" width="6" height="6.5" rx="1.2" /><path d="M8 4V2.8A1.2 1.2 0 0 0 6.8 1.6H3A1.2 1.2 0 0 0 1.8 2.8v4A1.2 1.2 0 0 0 3 8h1" /></svg>}
    </button>
  );
}
