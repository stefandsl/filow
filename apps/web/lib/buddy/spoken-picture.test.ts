import { expect, it, vi } from "vitest";
import { startSpokenPicture } from "./spoken-picture";

const shot = { images: ["first"], marked: [], screens: [], displays: [] };
it.each(["off", "ineligible", "cancel", "closed", "marked", "ready"])("checks %s before sending the preview", async scenario => {
  const controller = new AbortController();
  let allowed = scenario !== "off";
  const capture = vi.fn(async () => {
    if (scenario === "closed") allowed = false;
    return { ...shot, userInk: scenario === "marked" };
  });
  const eligible = vi.fn(async () => {
    if (scenario === "cancel") controller.abort();
    return scenario !== "ineligible";
  });
  const send = vi.fn(async () => {});
  const preview = { abort: controller };
  await startSpokenPicture(preview, () => allowed, eligible, capture, send);
  expect(eligible).toHaveBeenCalledTimes(scenario === "off" ? 0 : 1);
  expect(capture).toHaveBeenCalledTimes(["closed","marked","ready"].includes(scenario) ? 1 : 0);
  expect(send).toHaveBeenCalledTimes(scenario === "ready" ? 1 : 0);
  expect("shot" in preview).toBe(scenario === "ready");
});
