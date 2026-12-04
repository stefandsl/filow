import { requireEngine } from "@/lib/engineAuth";
import { askImages } from "@/lib/buddy/ask-images";
import { readPicture, pictureHelper, type BuddyAskRequest } from "@/lib/buddy/providers";
import { buddyLang } from "@/lib/buddy/lang";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = requireEngine(req);
  if (denied) return denied;
  const params = new URL(req.url).searchParams;
  const sees = params.get("sees");
  const helper = await pictureHelper(params.get("setup"), sees === null ? undefined : sees === "true").catch(() => undefined);
  return Response.json({ eligible: Boolean(helper) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const denied = requireEngine(req);
  if (denied) return denied;
  const body: BuddyAskRequest = await req.json().catch(() => null);
  if (!body || typeof body.question !== "string" || !body.question.trim()) return Response.json({ error: "invalid question" }, { status: 400 });
  const checked = askImages(body);
  if (checked instanceof Response) return checked;
  await readPicture({ ...checked, question: body.question.trim().slice(0, 2000), provider: body.provider, setup: body.setup,
    language: buddyLang(body.language) ?? "auto", history: body.history, userInk: body.userInk }, req.signal);
  return new Response(null, { status: 204 });
}
