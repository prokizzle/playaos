import { beforeEach, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ key: vi.fn(), booking: vi.fn() }));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  validateApiKey: mock.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async (original) => ({
  ...(await original<typeof import("@playa-os/auth")>()),
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/scheduling/booking-lookup", () => ({ getAdminBooking: mock.booking }));
const { schedulingRouter } = await import("../scheduling");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, asInactiveAdmin, MEMBER_HEADER } = await import("./member-token-helpers");
schedulingRouter.onError(errorHandler);
const ORG = "11111111-1111-4111-8111-111111111111";
const ID = "33333333-3333-4333-8333-333333333333";
const key = { Authorization: "Bearer pk_live_test" };
const headers = { ...key, ...MEMBER_HEADER };
beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  mock.key.mockResolvedValue({ orgId: ORG, keyId: "key", scopes: ["applications:read"], plan: "free" });
});
it("reads booking using the credential's organization", async () => {
  const booking = {
    id: ID,
    applicationId: ID,
    startsAt: "2026-10-10T12:00:00Z",
    endsAt: "2026-10-10T13:00:00Z",
    candidateName: "Sam",
    candidateEmail: "sam@example.com",
    timezone: "America/Chicago",
  };
  mock.booking.mockResolvedValue(booking);
  const response = await schedulingRouter.request(`/admin/scheduling/bookings/${ID}`, { headers });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(booking);
  expect(mock.booking).toHaveBeenCalledWith(ORG, ID);
});
it("foreign or missing bookings return 404", async () => {
  mock.booking.mockResolvedValue(null);
  expect((await schedulingRouter.request(`/admin/scheduling/bookings/${ID}`, { headers })).status).toBe(404);
});
it.each([asMember, asInactiveAdmin])("blocks nonadmin or inactive profiles", async (actor) => {
  actor();
  expect((await schedulingRouter.request(`/admin/scheduling/bookings/${ID}`, { headers })).status).toBe(403);
  expect(mock.booking).not.toHaveBeenCalled();
});
it("requires a member credential", async () => {
  expect((await schedulingRouter.request(`/admin/scheduling/bookings/${ID}`, { headers: key })).status).toBe(401);
  expect(mock.booking).not.toHaveBeenCalled();
});
