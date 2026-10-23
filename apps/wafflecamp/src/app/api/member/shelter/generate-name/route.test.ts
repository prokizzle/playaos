import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  bearer: vi.fn(),
  cookie: vi.fn(),
  generate: vi.fn(),
  legacy: vi.fn(() => {
    throw new Error("Legacy reached");
  }),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos" }));
vi.mock("@/lib/playaos/request", () => ({ getPlayaosBearerMember: mocks.bearer, requirePlayaosMember: mocks.cookie }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.legacy }));
vi.mock("ai", () => ({ gateway: vi.fn(), generateText: mocks.generate }));

import { POST } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
});
it("serves the same-origin onboarding browser using its verified cookie", async () => {
  mocks.cookie.mockResolvedValue({ member: { id: "m1", role: "member" }, domains: {} });
  mocks.generate.mockResolvedValue({ text: "Dust Home" });
  const response = await POST(
    new Request("https://camp.test/api/member/shelter/generate-name", {
      method: "POST",
      headers: { origin: "https://camp.test", "content-type": "application/json" },
      body: JSON.stringify({ shelterType: "tent", firstName: "Person" }),
    }),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ name: "Dust Home" });
  expect(mocks.legacy).not.toHaveBeenCalled();
});
it("rejects forged cross-origin cookie mutations before model or legacy use", async () => {
  const response = await POST(
    new Request("https://camp.test/api/member/shelter/generate-name", {
      method: "POST",
      headers: { origin: "https://evil.test" },
    }),
  );
  expect(response.status).toBe(403);
  expect(mocks.cookie).not.toHaveBeenCalled();
  expect(mocks.generate).not.toHaveBeenCalled();
  expect(mocks.legacy).not.toHaveBeenCalled();
});
