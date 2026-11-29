import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { afterEach, expect, it, vi } from "vitest";
import { tmpRoot } from "./test-tmp";

const { ensureModel, partFile } = createRequire(import.meta.url)("./stt.js");
// tar.bz2 containing fixture/tokens.txt. Even fixture preparation works on a PC without tar.
const valid = Buffer.from("QlpoOTFBWSZTWWLmebsAAHJ9gMqQAgBAAe+AAAFjL95ACAggAHUNRlAaA00eoGjamgkomjQ0AAAB93AahA9yEIp6rlLITPQIYHDTPtlkYnMEITAWr0wSgVG0OhF8Qnfol5AWiRqkynlwpq75s9mJB+LuSKcKEgxczzdg", "base64");
let profile: string;
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(profile, { recursive: true, force: true });
});

function prepare(bytes: Buffer) {
  profile = tmpRoot("speech-install");
  const models = path.join(profile, "models");
  fs.mkdirSync(models);
  const spec = {
    id: "installed", archive: "fixture", files: ["tokens.txt"], sizeBytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
  const part = partFile(profile, spec);
  fs.writeFileSync(part, bytes);
  return { models, spec, part };
}

it("installs with no system archive tools and preserves the complete model on the next request", async () => {
  const { models, spec, part } = prepare(valid);
  vi.stubEnv("PATH", "");
  vi.stubEnv("SystemRoot", path.join(profile, "no-system-tools"));
  const status = vi.fn();
  await ensureModel(profile, status, spec);
  expect(status).toHaveBeenLastCalledWith({ state: "ready", pct: 100 });
  fs.writeFileSync(part, "invalid");
  status.mockClear();
  await ensureModel(profile, status, spec);
  expect(status.mock.calls).toEqual([[{ state: "ready", pct: 100 }]]);
  expect(fs.readFileSync(path.join(models, spec.id, "tokens.txt"), "utf8")).toBe("sample token\n");
});

it("reports a malformed pinned archive once within five seconds and leaves no half folder", async () => {
  const { models, spec } = prepare(Buffer.from("broken archive"));
  const status = vi.fn();
  await ensureModel(profile, status, spec);
  expect(status.mock.calls.filter(([s]) => s.state === "extracting")).toHaveLength(1);
  expect(status).toHaveBeenLastCalledWith(expect.objectContaining({ state: "error", errorKey: "speech.installFailed" }));
  expect(fs.readdirSync(models, { withFileTypes: true }).filter(e => e.isDirectory())).toEqual([]);
}, 5000);

it("exits with failure even when the runtime only warns on unhandled rejections", async () => {
  const { models, spec, part } = prepare(Buffer.from("broken archive"));
  const worker = new Worker(path.join(__dirname, "stt-unpack.js"), {
    workerData: { archive: part, into: models, spec },
    execArgv: ["--unhandled-rejections=warn"],
  });
  const exit = await new Promise<number>((resolve, reject) => {
    worker.once("error", reject);
    worker.once("exit", resolve);
  });
  expect(exit).toBe(1);
});
