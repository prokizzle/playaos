import type { NextRequest } from "next/server";

import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ bearer: vi.fn(), join: vi.fn(), service: vi.fn() }));
vi.mock("@/lib/playaos/request", () => ({ getPlayaosBearerMember: mocks.bearer }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos", resolveBackend: () => "playaos" }));
vi.mock("@/lib/playaos/client", () => ({ getPlayaos: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: mocks.service }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

import { POST } from "./route";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.join.mockResolvedValue(undefined);
});
function request(): NextRequest {
  return new Request("https://camp.test/api/member/shelter/join", {
    method: "POST",
    headers: { authorization: "Bearer verified-profile", "content-type": "application/json" },
    body: JSON.stringify({ shelterId: "00000000-0000-0000-0000-000000000001" }),
  }) as NextRequest;
}
it.each(["applicant", "unknown"])("denies a verified %s token before shelter side effects", async (role) => {
  mocks.bearer.mockResolvedValue({ member: { id: "profile-1", role }, domains: { shelters: { join: mocks.join } } });
  const response = await POST(request());
  expect(response.status).toBe(403);
  expect(mocks.join).not.toHaveBeenCalled();
  expect(mocks.service).not.toHaveBeenCalled();
});
it.each(["member", "admin", "super_admin"])("preserves shelter access for %s", async (role) => {
  mocks.bearer.mockResolvedValue({ member: { id: "profile-1", role }, domains: { shelters: { join: mocks.join } } });
  expect((await POST(request())).status).toBe(201);
  expect(mocks.join).toHaveBeenCalledWith("profile-1", "00000000-0000-0000-0000-000000000001");
  expect(mocks.service).not.toHaveBeenCalled();
});
