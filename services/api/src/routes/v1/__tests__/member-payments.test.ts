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
vi.mock("@playa-os/portal-data/payments/member-page", () => ({ getMemberPaymentsPage: readPage }));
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
});
