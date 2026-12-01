import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { expect, it } from "vitest";
import { DICTIONARIES } from "../../packages/core/src/i18n";

it.each(["en","it","ja","ro","ru"] as const)("saves the marked display and shows the %s destination on the restored toolbar", lang => {
  const temp = path.resolve("tmp");
  mkdirSync(temp, { recursive:true });
  const dir = mkdtempSync(path.join(temp, "ink-electron-"));
  try {
    writeFileSync(path.join(dir, "labels.json"), JSON.stringify(DICTIONARIES[lang]));
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const electron = createRequire(import.meta.url)("electron");
    const result = execFileSync(electron, [path.resolve("tools/ink-save-fixture.cjs"), dir], {
      env, encoding:"utf8", timeout:25_000,
    });
    expect(result).toContain("Verified saved pixels and touch placement");
  } finally { rmSync(dir, { recursive:true, force:true }); }
}, 30_000); // Includes Electron startup on cold CI machines.
