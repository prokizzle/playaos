import type { NextRequest } from "next/server";

import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ authenticate: vi.fn(), mobile: vi.fn(), legacyAuth: vi.fn() }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos", resolveBackend: () => "playaos" }));
vi.mock("@/lib/playaos/api-request", () => ({ authenticatePlayaosApi: mocks.authenticate }));
vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: mocks.legacyAuth,
  apiError: (error: string, status: number) => Response.json({ error }, { status }),
  apiSuccess: (data: unknown) => Response.json(data),
}));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

import { ApiClientError } from "@playaos/api-client";

import { GET } from "./route";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.authenticate.mockResolvedValue({
    member: { id: "verified-profile" },
    domains: { shifts: { mobile: mocks.mobile } },
  });
});
function request(type: string): NextRequest {
  return new Request(`https://example.test/api/member/shifts?type=${type}&date=2030-08-24`, {
    headers: { Authorization: "Bearer member-token" },
  }) as NextRequest;
}
it.each(["available", "my-shifts"])("reads canonical %s through verified member domains", async (type) => {
  const shifts = [{ id: "canonical-shift", signupId: "canonical-signup", isEligible: false }];
  const profile = { status: "active", arrivalDate: "2030-08-26", departureDate: null };
  mocks.mobile.mockResolvedValue({ shifts, profile });
  const response = await GET(request(type));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(type === "my-shifts" ? { shifts } : { shifts, profile });
  expect(mocks.mobile).toHaveBeenCalledWith({ type, date: "2030-08-24" });
  expect(mocks.legacyAuth).not.toHaveBeenCalled();
});
it("passes authentication rejection through without reading shifts", async () => {
  mocks.authenticate.mockResolvedValue(Response.json({ error: "Unauthorized" }, { status: 401 }));
  expect((await GET(request("available"))).status).toBe(401);
  expect(mocks.mobile).not.toHaveBeenCalled();
});
it("preserves canonical API rejection without legacy fallback", async () => {
  mocks.mobile.mockRejectedValue(new ApiClientError(403, "Forbidden", "FORBIDDEN"));
  expect((await GET(request("available"))).status).toBe(403);
  expect(mocks.legacyAuth).not.toHaveBeenCalled();
});

// playa-0i3qp.11.83: the mobile app's event scope reaches the API, and its 409 reaches the app.
const candidates = [{ id: "event-2041", name: "Burn 2041", startDate: "2041-08-30", endDate: null }];
it("forwards the mobile app's ?eventId= to the API", async () => {
  mocks.mobile.mockResolvedValue({ shifts: [], profile: null });
  const scoped = new Request(
    "https://example.test/api/member/shifts?type=available&date=2041-08-30&eventId=event-2041",
    {
      headers: { Authorization: "Bearer member-token" },
    },
  ) as NextRequest;
  expect((await GET(scoped)).status).toBe(200);
  expect(mocks.mobile).toHaveBeenCalledWith({ type: "available", date: "2041-08-30", eventId: "event-2041" });
});
it("passes a 409 EVENT_REQUIRED on with its code and candidates", async () => {
  mocks.mobile.mockRejectedValue(new ApiClientError(409, "EVENT_REQUIRED", "Pick an event", undefined, { candidates }));
  const response = await GET(request("available"));
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "Pick an event", code: "EVENT_REQUIRED", details: { candidates } });
});
it("passes a 409 without details on with its code", async () => {
  mocks.mobile.mockRejectedValue(new ApiClientError(409, "EVENT_REQUIRED", "Pick an event"));
  const response = await GET(request("available"));
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "Pick an event", code: "EVENT_REQUIRED" });
});
