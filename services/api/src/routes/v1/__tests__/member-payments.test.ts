import { beforeEach, describe, expect, it, vi } from "vitest";

const { validateApiKey, readPage } = vi.hoisted(() => ({
  validateApiKey: vi.fn(),
  readPage: vi.fn(),
}));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  validateApiKey,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/auth")>("@playa-os/auth")),
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/payments/member-page", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/payments/member-page")>()),
  getMemberPaymentsPage: readPage,
}));
const { MemberPaymentsUnavailableError } = await import("@playa-os/portal-data/payments/member-page");
const { memberPaymentsRouter } = await import("../member-payments");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
memberPaymentsRouter.onError(errorHandler);
const ORG_ID = "11111111-1111-4111-8111-111111111111";
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER };
beforeEach(() => {
  vi.clearAllMocks();
  readPage.mockReset();
  asMember();
  validateApiKey.mockResolvedValue({ orgId: ORG_ID, scopes: ["members:read"], keyId: "key-1", plan: "free" });
  readPage.mockResolvedValue({
    year: 2027,
    duesStatus: {
      hasPaidBaseDues: true,
      hasPaidRvDues: false,
      ownsRvShelter: false,
      rvAmperage: null,
      rvType: null,
      totalPaid: 125,
    },
    payments: [],
    donationWidgetId: null,
  });
});
describe("member payment overview", () => {
  it("rejects an org key without a member session", async () => {
    const response = await memberPaymentsRouter.request("/members/me/payment-overview", {
      headers: { Authorization: "Bearer pk_live_test" },
    });
    expect(response.status).toBe(401);
    expect(readPage).not.toHaveBeenCalled();
  });
  it("pins the read to the verified member even if another profile/year is supplied", async () => {
    const response = await memberPaymentsRouter.request("/members/me/payment-overview?memberId=other&year=1999", {
      headers,
    });
    expect(response.status).toBe(200);
    expect(readPage).toHaveBeenCalledWith({ orgId: ORG_ID, profileId: SELF_PROFILE_ID });
    expect((await response.json()).year).toBe(2027);
  });
  it("requires the camp read scope", async () => {
    validateApiKey.mockResolvedValue({ orgId: ORG_ID, scopes: [], keyId: "key-1", plan: "free" });
    const response = await memberPaymentsRouter.request("/members/me/payment-overview", { headers });
    expect(response.status).toBe(403);
    expect(readPage).not.toHaveBeenCalled();
  });
  it.each([
    "No active camp year is configured for payments",
    "Member dues status is unavailable for the active camp year",
  ])("returns explicit payment unavailability for %s", async (message) => {
    readPage.mockRejectedValue(new MemberPaymentsUnavailableError(message));
    const response = await memberPaymentsRouter.request("/members/me/payment-overview", { headers });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "PAYMENT_UNAVAILABLE", error: message });
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });
  it("preserves database failures as server errors rather than returning zero data or a typed context error", async () => {
    readPage.mockRejectedValue(new Error("database unavailable"));
    const response = await memberPaymentsRouter.request("/members/me/payment-overview", { headers });
    expect(response.status).toBe(500);
    expect(await response.json()).not.toMatchObject({ code: "PAYMENT_UNAVAILABLE" });
  });
  it("returns a legitimate canonical zero snapshot successfully", async () => {
    readPage.mockResolvedValue({
      year: 2027,
      duesStatus: {
        hasPaidBaseDues: false,
        hasPaidRvDues: false,
        ownsRvShelter: false,
        rvAmperage: null,
        rvType: null,
        totalPaid: 0,
      },
      payments: [],
      donationWidgetId: null,
    });
    const response = await memberPaymentsRouter.request("/members/me/payment-overview", { headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      year: 2027,
      duesStatus: { totalPaid: 0, hasPaidBaseDues: false },
      payments: [],
    });
  });
});
