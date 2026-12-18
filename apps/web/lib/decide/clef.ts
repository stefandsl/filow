import { buildClefRequest, parseClefAnswers, type ClefResponse, type DecideRequest, type DecideResponse } from "@filow/core";
import { placeText, taskTarget } from "@/lib/modelRoles/resolve";
import { isOfflineError } from "@/lib/offlineError";

export const OLLAMA_URL = () => (process.env.OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/$/, "");
export const CLEF_LOCAL_MODEL = () => process.env.CLEF_MODEL || "clef-flash";
export const CLEF_CLOUDFLARE_MODEL = () => process.env.CLEF_CLOUDFLARE_MODEL || "@cf/cloudflare/clef-flash";

/** The decision model and where it runs: the user's choice in Settings when it can be used, else CLEF_LOCAL_MODEL here. */
export const clefTarget = () => taskTarget("decision", CLEF_LOCAL_MODEL());

/** Local decisions: Cloudflare Clef through Ollama's System One endpoint. Nothing leaves the machine unless the user chose his own server for it. */
export async function decideClefLocal(body: DecideRequest, signal?: AbortSignal): Promise<DecideResponse> {
  const target = await clefTarget();
  const model = target.model!;
  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(`${target.base}/v1/systemone`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...target.headers },
      body: JSON.stringify(buildClefRequest(body, model)),
      signal,
    });
  } catch (err) {
    if (isOfflineError(err) || (err as Error).name === "AbortError") throw err;
    throw new Error(`Ollama not reachable at ${placeText(target)}. Start Ollama (0.35.1+) and pull ${model} in Settings > Local models.`, { cause: err });
  }
  const latencyMs = Date.now() - started;
  if (res.status === 404) throw new Error(`Model ${model} not found in Ollama, or Ollama is older than 0.35.1. Pull it in Settings > Local models.`);
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${await res.text()}`);
  const { decisions, unmentioned } = parseClefAnswers((await res.json()) as ClefResponse, body);
  return { decisions, unmentioned, latencyMs, cost: 0, model: target.server ? `${model} (${target.server.name})` : `${model} (local)`, canVerify: true };
}

/**
 * Keep the local decision model resident and warm. Clef has no "generate" capability (Ollama 0.40
 * answers 400 to `/api/generate` for it), so the model is loaded with a one-question System One call;
 * `keep_alive: -1` stops Ollama from unloading it after the default five minutes. Called at take
 * start (local mode) so the first real decision is not a cold load. Returns the load time.
 */
export async function warmClefLocal(): Promise<{ ok: boolean; model: string; ms: number; error?: string }> {
  const target = await clefTarget();
  const model = target.model!;
  const started = Date.now();
  try {
    const res = await fetch(`${target.base}/v1/systemone`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...target.headers },
      body: JSON.stringify({
        model,
        keep_alive: -1,
        state: { transcript_most_recent_last: "warm-up" },
        questions: { warmup: { type: "noul", instructions: "Is this a warm-up request?" } },
      }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) return { ok: false, model, ms: Date.now() - started, error: `Ollama ${res.status}: ${(await res.text()).slice(0, 200)}` };
    return { ok: true, model, ms: Date.now() - started };
  } catch (err) {
    return { ok: false, model, ms: Date.now() - started, error: (err as Error).message };
  }
}

/**
 * Hosted Clef on Cloudflare Workers AI. Uses the Workers AI run endpoint with the
 * same System One body. Needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.
 * Not verified live; the body shape follows the Ollama/System One contract.
 */
export async function decideClefCloudflare(body: DecideRequest, signal?: AbortSignal): Promise<DecideResponse> {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!account || !token) throw new Error("CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are not set.");
  const model = CLEF_CLOUDFLARE_MODEL();
  const started = Date.now();
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ...buildClefRequest(body, model), model: undefined }),
    signal,
  });
  const latencyMs = Date.now() - started;
  if (!res.ok) throw new Error(`Workers AI ${res.status}: ${await res.text()}`);
  const json = (await res.json()) as { result?: ClefResponse } & ClefResponse;
  const { decisions, unmentioned } = parseClefAnswers(json.result ?? json, body);
  return { decisions, unmentioned, latencyMs, cost: null, model };
}
