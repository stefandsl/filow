/** The conversation read between two questions: one at a time, sent once nothing more of the last answer is asked of the model. */
export function createIdleRead() {
  let current: AbortController | null = null;
  const idle = {
    cancel() {
      current?.abort();
      current = null;
    },
    async start(after: Promise<unknown>[], may: () => boolean, send: (signal: AbortSignal) => Promise<unknown>) {
      idle.cancel();
      const { signal } = current = new AbortController();
      await Promise.allSettled(after);
      if (signal.aborted || !may()) return;
      await send(signal).catch(() => undefined); // the next question then reads it itself
    },
  };
  return idle;
}
