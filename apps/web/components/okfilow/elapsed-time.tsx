"use client";
import { useEffect, useRef, useState } from "react";
import { formatElapsed, Stopwatch } from "@/lib/buddy/elapsed";
import type { OkfKey } from "@/lib/buddy/text";

/**
 * How long the answer has run, beside Stop (idea from freefall's live timer, MIT:
 * github.com/walidboulanouar/freefall). Starts at 0:00 when it appears; stands still while paused.
 * role="timer" is not announced, so a screen reader is not told every second.
 */
export function ElapsedTime({ paused, t }: { paused: boolean; t: (k: OkfKey) => string }) {
  const watch = useRef<Stopwatch | null>(null);
  if (!watch.current) watch.current = new Stopwatch(performance.now());
  const [, setTick] = useState(0);
  useEffect(() => {
    if (paused) watch.current!.pause(performance.now());
    else watch.current!.resume(performance.now());
  }, [paused]);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 250);
    return () => clearInterval(id);
  }, []);
  return <span className="okf-elapsed" role="timer" aria-live="off" aria-label={t("elapsed")}>{formatElapsed(watch.current.elapsed(performance.now()))}</span>;
}
