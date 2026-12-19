import { NextResponse } from "next/server";
import type { SttStatus } from "@filow/core";

export const dynamic = "force-dynamic"; // Offline changes while the server runs

/** Tells the client which keyed transcription backends are configured and whether Offline is on. Never returns the keys. */
export async function GET() {
  return NextResponse.json<SttStatus>({
    elevenlabs: Boolean(process.env.ELEVENLABS_API_KEY),
    openai: Boolean(process.env.OPENAI_API_KEY),
    offline: process.env.FILOW_OFFLINE === "1",
  });
}
