import { NextResponse } from "next/server";
import { requireEngine } from "@/lib/engineAuth";
import { installedModels, serverSetup } from "@/lib/buddy/providers";

export const dynamic = "force-dynamic";

/**
 * What the setup for this computer picked for OK Filow's answers on this PC: "picture" (it reads the
 * screen), "text" (the user's words only: pictures are slow here) or "none". The panel's "Look at my
 * screen" switch shows this until the user chooses. Nothing is sent anywhere.
 */
export async function GET(req: Request) {
  const denied = requireEngine(req);
  if (denied) return denied;
  // The installed models, as for the answers themselves: a model already downloaded needs no free disk.
  const installed = await installedModels();
  const helper = (await serverSetup(new URL(req.url).searchParams.get("setup") ?? "auto", installed)).choices.screenHelper;
  // Ollama silent (still starting, or stopped): what is installed is unknown, so a lack of disk is too.
  // null is not kept by the panel, which asks again with the next question.
  const local = installed === undefined && helper.mode === "none" && helper.lacking === "disk" ? null : helper.mode;
  return NextResponse.json({ local }, { headers: { "Cache-Control": "no-store" } });
}
