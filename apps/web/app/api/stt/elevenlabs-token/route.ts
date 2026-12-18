import { requireEngine } from "@/lib/engineAuth";
import { consentDenied, sttRecipient } from "@/lib/buddy/outbound";
import { isOfflineError } from "@/lib/offlineError";
import { NextResponse } from "next/server";

/**
 * Mints a 15-minute single-use token so the browser can open the realtime WebSocket without the API key.
 * The token is what lets the microphone stream out, so it needs the user's yes for ElevenLabs
 * (x-filow-consent header): 403 without it, and nothing is requested.
 */
export async function POST(req: Request) {
  const denied = requireEngine(req);
  if (denied) return denied;
  if (process.env.FILOW_OFFLINE === "1") return NextResponse.json({ unavailable: "disabled" });
  const refused = consentDenied(req, "audio", sttRecipient("elevenlabs")!);
  if (refused) return refused;
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "ELEVENLABS_API_KEY not set" }, { status: 500 });

  try {
    const res = await fetch("https://api.elevenlabs.io/v1/single-use-token/realtime_scribe", {
      method: "POST",
      headers: { "xi-api-key": apiKey },
    });
    if (!res.ok) {
      return NextResponse.json({ error: `ElevenLabs ${res.status}: ${await res.text()}` }, { status: 502 });
    }
    const { token } = (await res.json()) as { token: string };
    return NextResponse.json({ token });
  } catch (err) {
    if (isOfflineError(err)) return NextResponse.json({ unavailable: "disabled" });
    return NextResponse.json({ error: (err as Error).message }, { status: 502 });
  }
}
