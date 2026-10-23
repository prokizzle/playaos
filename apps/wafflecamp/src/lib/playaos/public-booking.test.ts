import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ backend: "playaos", create: vi.fn(), details: vi.fn() }));
vi.mock("@playaos/api-client", () => ({ createClient: m.create }));
vi.mock("./flag", () => ({ resolveBackend: () => m.backend }));
vi.mock("./env", () => ({ getPlayaosApiUrl: () => "https://api.example.com", getPlayaosApiKey: () => "org-key" }));

import { publicBooking } from "./public-booking";

beforeEach(() => {
  vi.clearAllMocks();
  m.backend = "playaos";
  m.create.mockReturnValue({ publicBooking: { details: m.details } });
});
it("exposes only the capability-bound booking API", async () => {
  await publicBooking().details("opaque-token");
  expect(m.details).toHaveBeenCalledWith("opaque-token");
  expect(m.create).toHaveBeenCalledWith({ baseUrl: "https://api.example.com", apiKey: "org-key" });
  expect(publicBooking()).not.toHaveProperty("members");
});
it("does not access target credentials when legacy backend is active", () => {
  m.backend = "legacy";
  expect(() => publicBooking()).toThrow("unavailable");
  expect(m.create).not.toHaveBeenCalled();
});
