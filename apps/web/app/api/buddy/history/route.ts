import { requireEngine } from "@/lib/engineAuth";
import { readHistory, type BuddyAskRequest } from "@/lib/buddy/providers";
import { buddyLang } from "@/lib/buddy/lang";

export const dynamic = "force-dynamic";

/** OK Filow: the conversation, read on this PC after an answer and before the next question. No picture is taken or accepted. */
export async function POST(req: Request) {
  const denied = requireEngine(req);
  if (denied) return denied;
  const body: BuddyAskRequest = await req.json().catch(() => null);
  const screens = Array.isArray(body?.screens) ? body.screens : [];
  if (!screens.length || screens.length > 4 || !screens.every(s => Number.isInteger(s?.index)) || (body.history !== undefined && !Array.isArray(body.history))) {
    return Response.json({ error: "invalid history" }, { status: 400 });
  }
  await readHistory({ question: "", images: [], screens, provider: body.provider, setup: body.setup,
    sees: typeof body.sees === "boolean" ? body.sees : undefined, language: buddyLang(body.language) ?? "auto", history: body.history }, req.signal);
  return new Response(null, { status: 204 });
}
