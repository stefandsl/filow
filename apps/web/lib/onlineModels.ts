import { OPENROUTER_DECISION_MODEL } from "@/lib/decide/openrouter";
import { GENERATE_TEXT_MODEL, GENERATE_VISION_MODEL } from "@/lib/generate/providers";
import { VISION_MODEL } from "@/lib/vision/openrouter";
import { BUDDY_CLOUD_MODEL, drawCloudModel } from "@/lib/buddy/providers";
import type { ListedTask } from "@/lib/modelNumbers";

/** The online model each task uses right now, the user's own .env included. The whiteboard has its own chooser. */
export function onlineModels(): Array<{ task: ListedTask; model: string }> {
  return [
    { task: "answers", model: BUDDY_CLOUD_MODEL() },
    { task: "draw2d", model: drawCloudModel("draw2d") },
    { task: "draw3d", model: drawCloudModel("draw3d") },
    { task: "illustration", model: drawCloudModel("illustration") },
    { task: "decisions", model: OPENROUTER_DECISION_MODEL() },
    { task: "screen", model: VISION_MODEL() },
    { task: "scriptText", model: GENERATE_TEXT_MODEL() },
    { task: "scriptPictures", model: GENERATE_VISION_MODEL() },
  ];
}
