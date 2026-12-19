type Shell = { onOffline?: (fn: (value: boolean) => void) => () => void };

/** Calls `fn` when Offline is switched on in the desktop app, until the returned function is called. In a plain browser: never. */
export function onOffline(fn: () => void): () => void {
  const shell = (globalThis as { filow?: Shell }).filow;
  return shell?.onOffline?.((on) => { if (on) fn(); }) ?? (() => {});
}
