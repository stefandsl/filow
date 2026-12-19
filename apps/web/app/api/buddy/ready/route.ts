import { NextResponse } from "next/server";
import { requireEngine } from "@/lib/engineAuth";
import { freellmConfigured } from "@/lib/freellm";
import { isInstalled, type Ready } from "@/lib/buddy/modelOffer";
import { installedModels, NO_LOCAL_HELPER, NO_LOCAL_HELPER_DISK, resolveLocalHelper } from "@/lib/buddy/providers";

export const dynamic = "force-dynamic";

async function localReady(setup: string): Promise<Ready["local"]> {
  const installed = await installedModels();
  try {
    const helper = await resolveLocalHelper(setup, "", undefined, "okfilowAnswers", true, installed ?? []);
    // The user's own server or address: its models are not in this PC's list.
    if (helper.at) return true;
    return installed === undefined ? null : isInstalled(helper.model, installed) || "download";
  } catch (e) {
    const why = e instanceof Error ? e.message : "";
    if (why === NO_LOCAL_HELPER) return "memory";
    // Ollama silent: a model already downloaded needs no disk, and that is not known.
    return why === NO_LOCAL_HELPER_DISK && installed !== undefined ? "disk" : null;
  }
}

/** Which answers can work: this PC's model, FreeLLMAPI, the cloud. Only says that a key is there; sends nothing anywhere. */
export async function GET(req: Request) {
  const denied = requireEngine(req);
  if (denied) return denied;
  const setup = new URL(req.url).searchParams.get("setup") ?? "auto";
  const ready: Ready = { local: await localReady(setup), freellm: freellmConfigured(), cloud: Boolean(process.env.OPENROUTER_API_KEY) };
  return NextResponse.json(ready, { headers: { "Cache-Control": "no-store" } });
}
