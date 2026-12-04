// API floor: v0.9.0 introduced the think flag used by Filow. Model-specific floors remain separate.
const MIN_OLLAMA_VERSION = "0.9.0";
function runtimeState(version, minimum = MIN_OLLAMA_VERSION) {
  const match = typeof version === "string" && /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version);
  if (!match) return "unknown";
  const actual = match.slice(1, 4).map(Number);
  const required = minimum.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (actual[i] > required[i]) return "ready";
    if (actual[i] < required[i]) return "old";
  }
  return version.includes("-") ? "old" : "ready";
}
/** The last version read from each address, and until when it counts: a computer busy with a model answers late, and that is not a stopped Ollama. */
const seen = new Map();
/** A server elsewhere that does not answer may be off, and its chat would wait long: only this PC counts. */
const thisPc = (base) => { try { return /^(?:127(?:\.\d{1,3}){3}|localhost|\[::1\])$/i.test(new URL(base).hostname); } catch { return false; } };
const SEEN_MS = 30 * 60_000;
async function checkRuntime(base, headers = {}, signal, minimum = MIN_OLLAMA_VERSION) {
  try {
    const response = await fetch(`${base}/api/version`, { headers, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(3000)]) : AbortSignal.timeout(3000) });
    if (!response.ok) return { state: "unreachable", version: "", minimum };
    const { version } = await response.json();
    if (typeof version === "string" && thisPc(base)) seen.set(base, { version, until: Date.now() + SEEN_MS });
    return { state: runtimeState(version, minimum), version: typeof version === "string" ? version : "", minimum };
  } catch (error) {
    const last = seen.get(base);
    if (error?.name === "TimeoutError" && !signal?.aborted && last && last.until > Date.now()) return { state: runtimeState(last.version, minimum), version: last.version, minimum };
    if (error?.name !== "TimeoutError" && !signal?.aborted) seen.delete(base);
    return { state: "unreachable", version: "", minimum };
  }
}
module.exports = { MIN_OLLAMA_VERSION, runtimeState, checkRuntime };
