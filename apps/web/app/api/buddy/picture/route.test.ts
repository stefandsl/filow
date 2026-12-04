import { afterEach, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { readPicture, pictureHelper } from "@/lib/buddy/providers";

vi.mock("@/lib/buddy/providers", () => ({ readPicture: vi.fn(), pictureHelper: vi.fn() }));
const url = "http://localhost/api/buddy/picture";
const payload = { provider: "local", question: "read", images: ["data:image/png;base64,AA=="], screens: [{ index: 1 }] };
const post = (body: unknown) => POST(new Request(url, { method: "POST", body: JSON.stringify(body) }));

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });
it("checks engine access before eligibility and picture dispatch", async () => {
  vi.stubEnv("ACCESS_PASSWORD", "test");
  expect((await GET(new Request(url))).status).toBe(401);
  expect((await post(payload)).status).toBe(401);
  expect(pictureHelper).not.toHaveBeenCalled();
  expect(readPicture).not.toHaveBeenCalled();
});
it.each([{ question: "" }, { images: [] }, { screens: [] }, { images: ["invalid"] }])("rejects malformed ask inputs", async override => {
  vi.stubEnv("ACCESS_PASSWORD", "");
  expect((await post({ ...payload, ...override })).status).toBe(400);
  expect(readPicture).not.toHaveBeenCalled();
});
it("forwards only validated images and the request cancellation signal", async () => {
  vi.stubEnv("ACCESS_PASSWORD", "");
  const req = new Request(url, { method: "POST", body: JSON.stringify({ ...payload,
    images: Array(5).fill(payload.images[0]), screens: Array(5).fill(payload.screens[0]), language: "it" }) });
  expect((await POST(req)).status).toBe(204);
  expect(readPicture).toHaveBeenCalledWith(expect.objectContaining({ provider: "local", language: "it",
    images: Array(4).fill(payload.images[0]), screens: Array(4).fill(payload.screens[0]) }), req.signal);
});
