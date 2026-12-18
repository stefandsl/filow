import { NextResponse } from "next/server";
import { requireEngine } from "@/lib/engineAuth";
import { consentDenied, voiceRecipient } from "@/lib/buddy/outbound";
import { isOfflineError } from "@/lib/offlineError";

export const dynamic = "force-dynamic";

/**
 * OK Filow cloud voice: text in, ElevenLabs MP3 out. Only used when the user picked the cloud voice
 * and said yes to the answer text going to ElevenLabs (x-filow-consent header); 403 otherwise.
 */
export async function POST(req: Request) {
  const denied = requireEngine(req);
  if (denied) return denied;
  if (process.env.FILOW_OFFLINE === "1") return NextResponse.json({ error: "offline" }, { status: 409 });
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "No ElevenLabs key: add ELEVENLABS_API_KEY, or use the voice of this PC." }, { status: 409 });
  let text: string;
  try {
    text = String(((await req.json()) as { text?: unknown }).text ?? "").trim().slice(0, 1500);
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  if (!text) return NextResponse.json({ error: "text is empty" }, { status: 400 });
  const refused = consentDenied(req, "voice", voiceRecipient());
  if (refused) return refused;
  const voice = process.env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM";
  // ELEVENLABS_BASE_URL points it at a local stand-in for end-to-end checks, like OPENROUTER_BASE_URL.
  const base = (process.env.ELEVENLABS_BASE_URL || "").trim().replace(/\/+$/, "") || "https://api.elevenlabs.io";
  try {
    const res = await fetch(`${base}/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_64`, {
      method: "POST",
      headers: { "xi-api-key": apiKey, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({ text, model_id: process.env.ELEVENLABS_TTS_MODEL || "eleven_flash_v2_5" }),
    });
    if (!res.ok || !res.body) return NextResponse.json({ error: `ElevenLabs ${res.status}: ${(await res.text()).slice(0, 200)}` }, { status: 502 });
    return new Response(res.body, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
  } catch (err) {
    if (isOfflineError(err)) return NextResponse.json({ error: "offline" }, { status: 409 });
    return NextResponse.json({ error: (err as Error).message }, { status: 502 });
  }
}
