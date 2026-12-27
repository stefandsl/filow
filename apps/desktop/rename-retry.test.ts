import fs from "node:fs";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const { renameRetrying } = require("./rename-retry.js");
const err = (code: string) => Object.assign(new Error(code), { code });

describe("renameRetrying", () => {
  afterEach(() => vi.restoreAllMocks());
  it("retries while Windows says the file is busy, then renames", () => {
    let n = 0;
    const spy = vi.spyOn(fs, "renameSync").mockImplementation(() => { if (++n < 3) throw err(n === 1 ? "EPERM" : "EBUSY"); });
    renameRetrying("a", "b", 10, 1);
    expect(spy).toHaveBeenCalledTimes(3);
  });
  it("gives up after the tries with the last error; any other error at once", () => {
    const busy = vi.spyOn(fs, "renameSync").mockImplementation(() => { throw err("EACCES"); });
    expect(() => renameRetrying("a", "b", 4, 1)).toThrow("EACCES");
    expect(busy).toHaveBeenCalledTimes(4);
    busy.mockImplementation(() => { throw err("ENOENT"); });
    busy.mockClear();
    expect(() => renameRetrying("a", "b", 4, 1)).toThrow("ENOENT");
    expect(busy).toHaveBeenCalledTimes(1);
  });
  it("the log pruning uses it (the rename that failed under load in the gate)", () => {
    const diag = fs.readFileSync(new URL("./diag.js", import.meta.url), "utf8");
    expect(diag).toContain("renameRetrying(replacement, log);");
    expect(diag).not.toContain("fs.renameSync(replacement, log)");
  });
});
