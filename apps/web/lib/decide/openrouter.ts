import { SYSTEM_PROMPT, buildUserPrompt, parseDecisions, type DecideRequest, type DecideResponse } from "@filow/core";
import { openRouterChat } from "@/lib/openrouter";

/** Default: Claude Haiku 5.5, 101 of 127 talk points at 1.4 s and 12 of 12 safety cases (20/12/2026); Gemini 3.1 Flash Lite had 90 and 8, and obeyed orders written on a slide. */
export const OPENROUTER_DECISION_MODEL = () => process.env.OPENROUTER_DECISION_MODEL || "anthropic/claude-haiku-5.5";

/** Cloud decisions through an OpenRouter chat model answering JSON. */
export async function decideOpenRouter(body: DecideRequest, signal?: AbortSignal): Promise<DecideResponse> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is not set. Copy .env.example to .env.local, or pick a local provider in Settings.");
  const model = OPENROUTER_DECISION_MODEL();
  const started = Date.now();
  const { content, cost, model: used } = await openRouterChat(model, {
    temperature: 0,
    max_tokens: 500,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(body) },
    ],
  }, { signal });
  const latencyMs = Date.now() - started;
  const { decisions, unmentioned } = parseDecisions(content, body.bullets.map((b) => b.id));
  return { decisions, unmentioned, latencyMs, cost, model: used };
}
