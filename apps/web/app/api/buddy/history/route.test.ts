import { afterEach, expect, it, vi } from "vitest";
import { POST } from "./route";
import { readHistory } from "@/lib/buddy/providers";

vi.mock("@/lib/buddy/providers", () => ({ readHistory: vi.fn() }));
const payload = { provider: "local", screens: [{ index: 1 }], history: [{ role: "user", text: "a" }], language: "it", images: ["data:image/png;base64,AA=="] };
const request = (body: unknown) => new Request("http://localhost/api/buddy/history", { method: "POST", body: JSON.stringify(body) });

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });
it("checks engine access first", async () => {
  vi.stubEnv("ACCESS_PASSWORD", "test");
  expect((await POST(request(payload))).status).toBe(401);
  expect(readHistory).not.toHaveBeenCalled();
});
it.each([null, { screens: [] }, { screens: Array(5).fill({ index: 1 }) }, { screens: [{ index: "x" }] }, { history: "x" }])("rejects malformed input", async override => {
  vi.stubEnv("ACCESS_PASSWORD", "");
  expect((await POST(request(override && { ...payload, ...override }))).status).toBe(400);
  expect(readHistory).not.toHaveBeenCalled();
});
it("forwards no picture, and the request's cancellation", async () => {
  vi.stubEnv("ACCESS_PASSWORD", "");
  const req = request(payload);
  expect((await POST(req)).status).toBe(204);
  expect(readHistory).toHaveBeenCalledWith(expect.objectContaining({ provider: "local", language: "it", images: [], history: payload.history }), req.signal);
});
