import { NextResponse } from "next/server";
import { requireEngine } from "@/lib/engineAuth";
import { warmLocalModel } from "@/lib/buddy/providers";

export const dynamic = "force-dynamic";

/**
 * OK Filow: loads the local vision model into memory ahead of the first question, so it answers in
 * seconds instead of waiting for a cold load. Sends no image and no user text; local only. Not on a small
 * graphics card the local decision model needs whole (warmLocalModel): a take there keeps its model.
 */
export async function POST(req: Request) {
  const denied = requireEngine(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => ({}))) as { setup?: unknown; language?: unknown; sees?: unknown; displayCount?: unknown; onBattery?: unknown };
  return NextResponse.json(await warmLocalModel(body?.setup, {
    readAhead: body?.displayCount === 1 && body?.onBattery === false,
    signal: req.signal,
    language: typeof body?.language === "string" ? body.language : undefined,
    sees: typeof body?.sees === "boolean" ? body.sees : undefined,
  }));
}
