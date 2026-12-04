import { NextResponse } from "next/server";
import { dataUrlBytes, MAX_IMAGE_BYTES } from "@/lib/vision/openrouter";
import type { BuddyAskRequest } from "./providers";

export function askImages(body: BuddyAskRequest) {
  const sees = typeof body.sees === "boolean" ? body.sees : undefined;
  const images = sees === false ? [] : Array.isArray(body.images) ? body.images.slice(0, 4) : [];
  const screens = Array.isArray(body.screens) ? body.screens.slice(0, sees === false ? 4 : images.length) : [];
  if (sees !== false && (!images.length || screens.length !== images.length)) return NextResponse.json({ error: "one screenshot per screen is required" }, { status: 400 });
  for (const image of images) {
    if (typeof image !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(image)) return NextResponse.json({ error: "images must be JPEG, PNG or WebP data URLs" }, { status: 400 });
    if (dataUrlBytes(image) > MAX_IMAGE_BYTES) return NextResponse.json({ error: "image too large" }, { status: 413 });
  }
  return { sees, images, screens };
}
