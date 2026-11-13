import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { beforeEach, expect, it, vi } from "vitest";

// playa-0i3qp.11.83: the mobile app's event scope reaches the API, and its 409 reaches the app.
const mocks = vi.hoisted(() => ({
  authenticate: vi.fn(),
  legacyAuth: vi.fn(),
  legacy: vi.fn(() => {
    throw new Error("Legacy service touched");
  }),
  getCurrentMember: vi.fn(),
  getMemberPage: vi.fn(),
  create: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos", resolveBackend: () => "playaos" }));
vi.mock("@/lib/playaos/api-request", () => ({ authenticatePlayaosApi: mocks.authenticate }));
vi.mock("@/lib/playaos/client", () => ({ getPlayaos: mocks.legacy }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: mocks.legacy }));
vi.mock("@/lib/notifications/logistics", () => ({ notifyAdminsOfMemberChange: vi.fn() }));
vi.mock("@/lib/services/fee-calculator", () => ({ calculateMemberFees: vi.fn(), updateMemberFees: vi.fn() }));
vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: mocks.legacyAuth,
  apiError: (error: string, status: number) => Response.json({ error }, { status }),
  apiSuccess: (data: unknown, status = 200) => Response.json(data, { status }),
}));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

import { DELETE, GET, POST } from "./route";

const SHELTER_ID = "6f1c1a3e-2b0d-4c8e-9a51-3d2f0b7e4c11";
const candidates = [{ id: "event-2041", name: "Burn 2041", startDate: "2041-08-30", endDate: null }];
const tent = { shelterType: "tent", maxOccupants: 2, shelterLengthFt: 10, shelterWidthFt: 10, shelterHeightFt: 6 };

function request(method: string, query: string, body?: unknown): NextRequest {
  return new Request(`https://example.test/api/member/shelter${query}`, {
    method,
    headers: { Authorization: "Bearer member-token", "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as NextRequest;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authenticate.mockResolvedValue({
    member: { id: "verified-profile" },
    domains: {
      session: { getCurrentMember: mocks.getCurrentMember },
      shelters: { getMemberPage: mocks.getMemberPage, create: mocks.create, delete: mocks.remove },
    },
  });
  mocks.getCurrentMember.mockResolvedValue({ id: "verified-profile" });
  mocks.getMemberPage.mockResolvedValue({ availableShelters: [], currentShelter: null, pendingInvites: [] });
  mocks.create.mockResolvedValue({ shelterId: SHELTER_ID });
  mocks.remove.mockResolvedValue({ shelterType: "tent" });
});

it("GET forwards ?eventId= and keeps the year fallback", async () => {
  expect((await GET(request("GET", "?eventId=event-2041"))).status).toBe(200);
  expect(mocks.getMemberPage).toHaveBeenCalledWith("verified-profile", expect.any(Number), { eventId: "event-2041" });
  await GET(request("GET", ""));
  expect(mocks.getMemberPage).toHaveBeenLastCalledWith("verified-profile", new Date().getFullYear(), undefined);
});

it("POST forwards ?eventId= with the create", async () => {
  expect((await POST(request("POST", "?eventId=event-2041", tent))).status).toBe(201);
  expect(mocks.create).toHaveBeenCalledWith(
    "verified-profile",
    expect.objectContaining({ scope: { eventId: "event-2041" }, shelterType: "tent" }),
  );
});

it("DELETE forwards ?eventId=", async () => {
  expect((await DELETE(request("DELETE", "?eventId=event-2041", { shelterId: SHELTER_ID }))).status).toBe(200);
  expect(mocks.remove).toHaveBeenCalledWith("verified-profile", SHELTER_ID, { eventId: "event-2041" });
});

it.each([
  ["GET", () => GET(request("GET", "")), () => mocks.getMemberPage],
  ["POST", () => POST(request("POST", "", tent)), () => mocks.create],
  ["DELETE", () => DELETE(request("DELETE", "", { shelterId: SHELTER_ID })), () => mocks.remove],
] as const)("%s passes a 409 EVENT_REQUIRED on with its code and candidates", async (_method, call, target) => {
  target().mockRejectedValue(new ApiClientError(409, "EVENT_REQUIRED", "Pick an event", undefined, { candidates }));
  const response = await call();
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "Pick an event", code: "EVENT_REQUIRED", details: { candidates } });
  expect(mocks.legacy).not.toHaveBeenCalled();
});
