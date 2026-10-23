import { NextRequest } from "next/server";

import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), status: vi.fn(), reserve: vi.fn(), cancel: vi.fn() }));
vi.mock("@/lib/playaos/flag", () => ({ resolveBackend: () => "playaos", globalBackend: () => "playaos" }));
vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosMember: vi.fn(),
  getPlayaosBearerMember: async () => ({
    member: { id: "member", role: "member" },
    domains: { memberBikes: { getFleetStatus: mocks.status, reserveFleet: mocks.reserve, cancelFleet: mocks.cancel } },
  }),
}));
vi.mock("@/lib/playaos", () => ({
  getPlayaos: () => ({
    memberBikes: { getFleetStatus: mocks.status, reserveFleet: mocks.reserve, cancelFleet: mocks.cancel },
  }),
}));
vi.mock("@/lib/api/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/auth")>()),
  getAuthenticatedUser: mocks.auth,
}));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

import { DELETE } from "./[id]/route";
import { GET, POST } from "./route";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockImplementation(() => {
    throw new Error("Legacy authentication reached");
  });
});
it("reads fleet status without a legacy database client", async () => {
  mocks.status.mockResolvedValue({ bikeTypes: [], rental: null, hasSignedWaiver: false, year: 2028 });
  const response = await GET(
    new NextRequest("https://camp.example/api/member/bikes", { headers: { authorization: "Bearer token" } }),
  );
  expect(response.status).toBe(200);
  expect(mocks.status).toHaveBeenCalled();
});
it("reserves through member-bound fleet operation", async () => {
  mocks.reserve.mockResolvedValue({
    id: "reservation",
    status: "pending_waiver",
    depositAmount: 100,
    waiverSigned: false,
  });
  const bikeTypeId = "11111111-1111-4111-8111-111111111111";
  const response = await POST(
    new NextRequest("https://camp.example/api/member/bikes", {
      method: "POST",
      headers: { authorization: "Bearer token", "Content-Type": "application/json" },
      body: JSON.stringify({ bikeTypeId }),
    }),
  );
  expect(response.status).toBe(201);
  expect(mocks.reserve).toHaveBeenCalledWith(bikeTypeId);
});
it("cancels through acting member operation", async () => {
  mocks.cancel.mockResolvedValue({ cancelled: true });
  const response = await DELETE(
    new NextRequest("https://camp.example/api/member/bikes/rental", {
      method: "DELETE",
      headers: { authorization: "Bearer token" },
    }),
    { params: Promise.resolve({ id: "rental" }) },
  );
  expect(response.status).toBe(200);
  expect(mocks.cancel).toHaveBeenCalledWith("rental");
});
