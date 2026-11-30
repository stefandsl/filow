import type { OkFilowBridge, OkFilowStatus } from "./bridge";

type Status = Pick<OkFilowStatus, "enabled" | "mode" | "takeRunning" | "provider" | "offline">;

export function idleForWarmup(s: Status) {
  return s.enabled && !s.takeRunning && s.mode === "idle" && (s.provider === "local" || s.offline);
}

/** The recognizer stays in the question session. Check for a shortcut or a setting
 * change before beginning the second load, which capture never has to await. */
export async function warmQuestionVoice(bridge: Pick<OkFilowBridge, "stt" | "tts" | "status">, signal: AbortSignal, systemVoices: () => void) {
  const idle = async () => {
    if (signal.aborted) return null;
    const s = await bridge.status();
    return !signal.aborted && s.enabled && !s.takeRunning && s.mode === "idle" ? s : null;
  };
  if (!(await idle()) || !(await bridge.stt.warm?.())) return;
  const s = await idle();
  if (s?.voice === "natural") await bridge.tts?.warm();
  if (s?.voice === "system" || (s?.voice === "cloud" && s.offline)) systemVoices();
}

// One opportunity per panel. A shortcut can arrive before status or engine headers resolve.
export function createPanelWarmup() {
  let spent = false;
  let pending: AbortController | undefined;
  return {
    interrupt() {
      spent = true;
      pending?.abort();
    },
    schedule(run: (signal: AbortSignal, claim: () => boolean) => Promise<void>) {
      if (spent) return;
      const controller = new AbortController();
      pending = controller;
      const timer = setTimeout(() => void run(controller.signal, () => {
        if (spent || controller.signal.aborted) return false;
        spent = true;
        return true;
      }), 5000);
      return () => {
        clearTimeout(timer);
        controller.abort();
        if (pending === controller) pending = undefined;
      };
    },
  };
}
