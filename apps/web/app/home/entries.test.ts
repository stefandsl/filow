import { expect, it } from "vitest";
import { entries } from "./entries";

it("keeps all nine slice-one actions in Welcome order", () => {
  expect(entries.map(({ id, destination }) => [id, destination])).toEqual([
    ["points", "/"], ["slides", "/"], ["phone", "/"], ["buddy", "openOkFilow"],
    ["board", "openWhiteboard"], ["dictation", "/settings/local"], ["daily", "/day-by-day"],
    ["settings", "/settings"], ["help", "/tour"],
  ]);
});
