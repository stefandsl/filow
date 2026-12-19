import { afterEach, expect, it, vi } from "vitest";
import { GET } from "./route";

afterEach(() => { vi.unstubAllEnvs(); });

it.each([["1", true], ["", false]])("says whether Offline is on (FILOW_OFFLINE=%s)", async (value, offline) => {
  vi.stubEnv("FILOW_OFFLINE", value); vi.stubEnv("OPENAI_API_KEY", "test-value");
  const body = await (await GET()).json();
  expect(body).toMatchObject({ offline, openai: true });
  expect(JSON.stringify(body)).not.toContain("test-value");
});
