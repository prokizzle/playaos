import { beforeEach, describe, expect, it, vi } from "vitest";

const { validateApiKey, bootstrap, dashboard, mobile } = vi.hoisted(() => ({
  validateApiKey: vi.fn(),
  bootstrap: vi.fn(),
  dashboard: vi.fn(),
  mobile: vi.fn(),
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
vi.mock("@playa-os/portal-data/members/bootstrap", () => ({
  getMemberBootstrap: bootstrap,
  getMemberDashboard: dashboard,
}));
vi.mock("@playa-os/portal-data/members/mobile-dashboard", () => ({
  getMobileMemberDashboard: mobile,
  MissingMobileCampYearError: class extends Error {},
}));
const { memberBootstrapRouter } = await import("../member-bootstrap");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
memberBootstrapRouter.onError(errorHandler);
const ORG_ID = "11111111-1111-4111-8111-111111111111";
const key = { Authorization: "Bearer pk_live_test" };
const profile = {
  id: SELF_PROFILE_ID,
  name: "Member",
  firstName: "Member",
  lastName: "Name",
  email: "member@example.com",
  role: "member",
  isDeveloper: false,
  phone: null,
  emergencyContactName: null,
  emergencyContactPhone: null,
  dietaryRestrictions: [],
  tshirtSize: null,
  profilePhotoPath: null,
  onboardingPasswordDone: true,
  playaName: null,
  homeCity: null,
  bio: null,
  referralCode: "own-referral",
  otherAllergies: null,
  hasEpipen: false,
};
beforeEach(() => {
  vi.clearAllMocks();
  bootstrap.mockReset();
  dashboard.mockReset();
  mobile.mockReset();
  asMember();
  validateApiKey.mockResolvedValue({ orgId: ORG_ID, scopes: ["members:read"], keyId: "key-1", plan: "free" });
  bootstrap.mockResolvedValue({
    year: 2026,
    profile,
    campYear: null,
    confirmedShelterAssignment: null,
    unsignedDocuments: [],
  });
});
describe("member bootstrap authorization", () => {
  it.each(["bootstrap", "dashboard"])("requires a member token for %s", async (operation) => {
    const response = await memberBootstrapRouter.request(`/members/me/${operation}`, { headers: key });
    expect(response.status).toBe(401);
    expect(bootstrap).not.toHaveBeenCalled();
    expect(dashboard).not.toHaveBeenCalled();
  });
  it("pins bootstrap to authenticated profile even when caller supplies another profile query", async () => {
    const response = await memberBootstrapRouter.request("/members/me/bootstrap?profileId=someone-else", {
      headers: { ...key, ...MEMBER_HEADER },
    });
    expect(response.status).toBe(200);
    expect(bootstrap).toHaveBeenCalledWith({ orgId: ORG_ID, profileId: SELF_PROFILE_ID });
  });
  it("strips unexpected profile credentials from the response", async () => {
    bootstrap.mockResolvedValue({
      year: 2026,
      profile: { ...profile, calendarFeedToken: "secret" },
      campYear: null,
      confirmedShelterAssignment: null,
      unsignedDocuments: [],
    });
    const response = await memberBootstrapRouter.request("/members/me/bootstrap", {
      headers: { ...key, ...MEMBER_HEADER },
    });
    expect(response.status).toBe(200);
    expect((await response.json()).profile).not.toHaveProperty("calendarFeedToken");
  });
  it("does not turn a gate read failure into empty documents", async () => {
    bootstrap.mockRejectedValue(new Error("document database unavailable"));
    const response = await memberBootstrapRouter.request("/members/me/bootstrap", {
      headers: { ...key, ...MEMBER_HEADER },
    });
    expect(response.status).toBe(500);
  });
});

it.each(["member", "admin"] as const)(
  "pins the mobile briefing for %s regardless of supplied profile/org/year",
  async (role) => {
    asMember(role);
    mobile.mockResolvedValue({
      year: 2027,
      failedSections: [],
      profile: {
        id: SELF_PROFILE_ID,
        name: "Me",
        email: null,
        role,
        status: "active",
        playaName: null,
        homeCity: null,
        profilePhotoUrl: null,
        isAttendingThisYear: true,
      },
      hasPaidBaseDues: true,
      payment: null,
      shelter: null,
      upcomingShifts: [],
      unsignedDocumentsCount: 0,
      importantDates: [],
      referralLink: null,
    });
    const response = await memberBootstrapRouter.request(
      "/members/me/mobile-dashboard?dateFrom=2027-08-19&profileId=other&orgId=other&year=2040",
      { headers: { ...key, ...MEMBER_HEADER } },
    );
    expect(response.status).toBe(200);
    expect(mobile).toHaveBeenCalledWith(ORG_ID, SELF_PROFILE_ID, "2027-08-19");
  },
);
it("requires a member and a valid calendar cutoff for mobile briefing", async () => {
  expect(
    (await memberBootstrapRouter.request("/members/me/mobile-dashboard?dateFrom=2027-08-19", { headers: key })).status,
  ).toBe(401);
  expect(
    (
      await memberBootstrapRouter.request("/members/me/mobile-dashboard?dateFrom=2027-02-30", {
        headers: { ...key, ...MEMBER_HEADER },
      })
    ).status,
  ).toBe(400);
  expect(mobile).not.toHaveBeenCalled();
});
