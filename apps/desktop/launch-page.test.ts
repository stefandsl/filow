import { expect, it } from "vitest";
import { launchPage } from "./tour";

it.each([
  [null, false, "/", "/home", undefined],
  [{ models: [] }, true, "/", "/tour?next=%2F", undefined],
  [null, true, "/settings/local?auto=a", "/tour?next=%2Fsettings%2Flocal%3Fauto%3Da", undefined],
  [null, true, "/home", "/tour?next=%2F", undefined],
  [{ models: ["a", "b"], ollama: true }, false, "/", "/settings/local?auto=a%2Cb&ollama=1", undefined],
  [{ models: ["a"] }, true, "/", "/tour?next=%2Fsettings%2Flocal%3Fauto%3Da", "/settings/local?auto=a"],
] as const)("selects the first page for %j, practice %j, return %s", (choices, pending, next, page, saveNext) => {
  expect(launchPage(choices, pending, next)).toEqual({ page, saveNext });
});
