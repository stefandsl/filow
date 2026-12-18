// Per-slide generators for /api/script/generate: OpenRouter (cloud) and Ollama (local).
// Both return the same shape; the route picks one and wraps it with the PII guard.
import { buildGenerateUserPrompt, GENERATE_SYSTEM_PROMPT, parseGenerated, type GeneratedSlide, type SlideInput } from "@filow/core";
import { placeText, taskTarget } from "@/lib/modelRoles/resolve";
import { openRouterChat } from "@/lib/openrouter";
import { freellmRecipient, routerRecipient } from "@/lib/buddy/outbound";
import { freellmChat, scriptCloud } from "@/lib/freellm";
import { isOfflineError } from "@/lib/offlineError";

export type SlideResult = { generated: GeneratedSlide; cost: number | null; model: string };

export const GENERATE_TEXT_MODEL = () => process.env.OPENROUTER_GENERATE_MODEL || "google/gemini-2.5-flash-lite";
export const GENERATE_VISION_MODEL = () => process.env.OPENROUTER_GENERATE_VISION_MODEL || "google/gemini-3.1-flash-lite";
/**
 * Who receives a script that is written or translated outside this PC: OpenRouter and the makers of
 * both models, or FreeLLMAPI when the user chose it for scripts (SCRIPT_CLOUD=freellm, Settings).
 */
export const scriptRecipient = (cloud: "openrouter" | "freellm" = scriptCloud()) =>
  cloud === "freellm" ? freellmRecipient() : routerRecipient([GENERATE_TEXT_MODEL(), GENERATE_VISION_MODEL()]);
/** Gemma 4 E2B: text + image, Italian included, ~5-7 GB, fits 8 GB RAM. E4B on 16 GB, qwen3-vl:2b as the light fallback. */
export const GENERATE_LOCAL_MODEL = () => process.env.GENERATE_LOCAL_MODEL || "gemma4:e2b";

const fallbackTitle = (s: SlideInput) => s.title?.trim() || `Slide ${s.index + 1}`;

export async function generateSlideOpenRouter(slide: SlideInput, opts: { language?: string; total: number }): Promise<SlideResult> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is not set; pick a local model in Settings or add the key.");
  const model = slide.imageBase64 ? GENERATE_VISION_MODEL() : GENERATE_TEXT_MODEL();
  const text = buildGenerateUserPrompt(slide, opts);
  const content: unknown = slide.imageBase64
    ? [
        { type: "text", text },
        { type: "image_url", image_url: { url: `data:image/jpeg;base64,${slide.imageBase64}` } },
      ]
    : text;
  const { content: answer, cost, model: used } = await openRouterChat(model, slide.imageBase64 ? "vision" : "text", {
    temperature: 0.3,
    max_tokens: 500,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: GENERATE_SYSTEM_PROMPT },
      { role: "user", content },
    ],
  });
  return { generated: parseGenerated(answer, fallbackTitle(slide)), cost, model: used };
}

/**
 * Ollama /api/chat. For Gemma 4 the image goes on the message before the text (the model reads
 * it first) and num_ctx is raised so OCR-like slides keep their visual tokens.
 */
export async function generateSlideOllama(slide: SlideInput, opts: { language?: string; total: number }): Promise<SlideResult> {
  // the model the user chose for "script from slides" in Settings, when it can be used now
  const target = await taskTarget("generate", GENERATE_LOCAL_MODEL());
  const model = target.model!;
  const message: Record<string, unknown> = { role: "user", content: buildGenerateUserPrompt(slide, opts) };
  if (slide.imageBase64) message.images = [slide.imageBase64];
  let res: Response;
  try {
    res = await fetch(`${target.base}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...target.headers },
      body: JSON.stringify({
        model,
        stream: false,
        format: "json",
        options: { temperature: 0.3, num_ctx: slide.imageBase64 ? 8192 : 4096 },
        messages: [{ role: "system", content: GENERATE_SYSTEM_PROMPT }, message],
      }),
    });
  } catch (err) {
    if (isOfflineError(err)) throw err;
    throw new Error(`Ollama not reachable at ${placeText(target)}. Start Ollama and pull ${model} in Settings > Local models.`, { cause: err });
  }
  if (res.status === 404) throw new Error(`Model ${model} not found in Ollama. Pull it in Settings > Local models.`);
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = (await res.json()) as { message?: { content?: string } };
  return { generated: parseGenerated(json.message?.content ?? "", fallbackTitle(slide)), cost: 0, model: `${model} (${target.server ? target.server.name : "local"})` };
}

/** Through the user's FreeLLMAPI router; a slide with a picture needs a model with vision there. */
export async function generateSlideFreeLlm(slide: SlideInput, opts: { language?: string; total: number }): Promise<SlideResult> {
  const text = buildGenerateUserPrompt(slide, opts);
  const content: unknown = slide.imageBase64
    ? [
        { type: "text", text },
        { type: "image_url", image_url: { url: `data:image/jpeg;base64,${slide.imageBase64}` } },
      ]
    : text;
  const { content: answer, model } = await freellmChat({
    temperature: 0.3,
    max_tokens: 500,
    messages: [
      { role: "system", content: GENERATE_SYSTEM_PROMPT },
      { role: "user", content },
    ],
  });
  return { generated: parseGenerated(answer, fallbackTitle(slide)), cost: 0, model };
}

export type GenerateProviderId = "openrouter" | "ollama" | "freellm";

/**
 * Offline switch forces Ollama; otherwise the request's choice, else GENERATE_PROVIDER, else the
 * cloud the user chose for scripts in Settings (`scriptCloud`: OpenRouter unless they picked FreeLLMAPI).
 */
export function resolveGenerateProvider(requested?: string): GenerateProviderId {
  if (process.env.FILOW_OFFLINE === "1") return "ollama";
  if (requested === "ollama" || requested === "openrouter" || requested === "freellm") return requested;
  const env = process.env.GENERATE_PROVIDER;
  if (env === "ollama") return env;
  // "the cloud" is one choice everywhere (`scriptCloud`): the notice names who really gets the slides
  if (env === "openrouter" || env === "freellm") return scriptCloud();
  // A local decision provider implies a local-first user: generate locally too.
  if ((process.env.DECISION_PROVIDER || "").startsWith("clef-local")) return "ollama";
  return scriptCloud();
}
