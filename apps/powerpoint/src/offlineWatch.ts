/**
 * Asks once a second whether Offline is on, from now until the returned function is called, and calls
 * `stop` once when it is. The pane has no line to the Filow window, only to its server on this PC. A
 * question that fails says nothing about Offline: the take goes on and the next question counts.
 */
export function watchOffline(read: () => Promise<boolean>, stop: () => void, everyMs = 1000): () => void {
  let over = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = async () => {
    const offline = await read().catch(() => false);
    if (over) return;
    if (!offline) { timer = setTimeout(() => void look(), everyMs); return; }
    over = true;
    stop();
  };
  void look();
  return () => { over = true; clearTimeout(timer); };
}
