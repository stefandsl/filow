import fs from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { renameBusy } from "./builder.mjs";

const refuse = (code: string) => () => { throw Object.assign(new Error(code), { code }); };
afterEach(() => { vi.restoreAllMocks(); });

it("tries a rename again while another program holds the folder", () => {
  const rename = vi.spyOn(fs, "renameSync").mockImplementationOnce(refuse("EPERM")).mockImplementationOnce(refuse("EBUSY")).mockImplementation(() => {});
  renameBusy("a", "b");
  expect(rename.mock.calls).toEqual([["a", "b"], ["a", "b"], ["a", "b"]]);
});
it("does not hide another error", () => {
  const rename = vi.spyOn(fs, "renameSync").mockImplementation(refuse("ENOENT"));
  expect(() => renameBusy("a", "b")).toThrow("ENOENT");
  expect(rename).toHaveBeenCalledOnce();
});
