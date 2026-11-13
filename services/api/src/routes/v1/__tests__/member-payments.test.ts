import { beforeEach, describe, expect, it, vi } from "vitest";

const { validateApiKey, readPage, activeYear, resolveScope } = vi.hoisted(() => ({
  validateApiKey: vi.fn(),
  readPage: vi.fn(),
  activeYear: vi.fn(),
  resolveScope: vi.fn(),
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
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: activeYear }));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: resolveScope,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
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
const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const event = {
  id: EVENT_ID,
  name: "Burn 2027",
  slug: "burn-2027",
  startDate: "2027-08-29",
  endDate: null,
  status: "published",
};
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER };
beforeEach(() => {
  vi.clearAllMocks();
  readPage.mockReset();
  asMember();
  activeYear.mockReset();
  activeYear.mockResolvedValue({ year: 2027 });
  resolveScope.mockReset();
  resolveScope.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  validateApiKey.mockResolvedValue({ orgId: ORG_ID, scopes: ["members:read"], keyId: "key-1", plan: "free" });
  readPage.mockResolvedValue({
    year: 2027,
    eventId: null,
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
  it("pins the read to the verified member even if another profile is supplied", async () => {
    const response = await memberPaymentsRouter.request("/members/me/payment-overview?memberId=other", { headers });
    expect(response.status).toBe(200);
    expect(readPage).toHaveBeenCalledWith({ orgId: ORG_ID, profileId: SELF_PROFILE_ID, scope: { year: 2027 } });
    expect((await response.json()).year).toBe(2027);
  });
  it("resolves the configured active year like a year-only request when no scope is sent", async () => {
    resolveScope.mockResolvedValue({ status: "event", event });
    const response = await memberPaymentsRouter.request("/members/me/payment-overview", { headers });
    expect(response.status).toBe(200);
    expect(resolveScope).toHaveBeenCalledWith({ orgId: ORG_ID, year: 2027, eventId: undefined });
    expect(readPage).toHaveBeenCalledWith({
      orgId: ORG_ID,
      profileId: SELF_PROFILE_ID,
      scope: { year: 2027, eventId: EVENT_ID },
    });
  });
  it("reads an explicit event without consulting the active year", async () => {
    resolveScope.mockResolvedValue({ status: "event", event });
    const response = await memberPaymentsRouter.request(`/members/me/payment-overview?eventId=${EVENT_ID}`, {
      headers,
    });
    expect(response.status).toBe(200);
    expect(activeYear).not.toHaveBeenCalled();
    expect(readPage).toHaveBeenCalledWith({
      orgId: ORG_ID,
      profileId: SELF_PROFILE_ID,
      scope: { year: 2027, eventId: EVENT_ID },
    });
  });
  it("reads an explicit year on the annual path", async () => {
    const response = await memberPaymentsRouter.request("/members/me/payment-overview?year=2026", { headers });
    expect(response.status).toBe(200);
    expect(activeYear).not.toHaveBeenCalled();
    expect(readPage).toHaveBeenCalledWith({ orgId: ORG_ID, profileId: SELF_PROFILE_ID, scope: { year: 2026 } });
  });
  it("returns 409 EVENT_REQUIRED with candidates when the year matches several events", async () => {
    resolveScope.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [event, { ...event, id: ORG_ID }],
    });
    const response = await memberPaymentsRouter.request("/members/me/payment-overview?year=2027", { headers });
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.code).toBe("EVENT_REQUIRED");
    expect(body.details.candidates).toHaveLength(2);
    expect(readPage).not.toHaveBeenCalled();
  });
  it("returns 404 for an event outside the organization", async () => {
    resolveScope.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });
    const response = await memberPaymentsRouter.request(`/members/me/payment-overview?eventId=${EVENT_ID}`, {
      headers,
    });
    expect(response.status).toBe(404);
    expect(readPage).not.toHaveBeenCalled();
  });
  it("rejects an out-of-range year with 400 before any read", async () => {
    const response = await memberPaymentsRouter.request("/members/me/payment-overview?year=1999", { headers });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION" });
    expect(resolveScope).not.toHaveBeenCalled();
    expect(readPage).not.toHaveBeenCalled();
  });
  it("returns 503 rather than guessing a calendar year when no active camp year is configured", async () => {
    activeYear.mockResolvedValue(null);
    const response = await memberPaymentsRouter.request("/members/me/payment-overview", { headers });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "PAYMENT_UNAVAILABLE" });
    expect(readPage).not.toHaveBeenCalled();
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
      eventId: null,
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
describe("member payment overview hides draft events from non-admins (playa-0i3qp.11.127)", () => {
  const draft = { ...event, status: "draft" };
  const path = `/members/me/payment-overview?eventId=${EVENT_ID}`;
  it("answers a member's draft event like an unknown id", async () => {
    resolveScope.mockResolvedValue({ status: "event", event: draft });
    const response = await memberPaymentsRouter.request(path, { headers });
    expect(response.status).toBe(404);
    expect(readPage).not.toHaveBeenCalled();
  });
  it("still reads a draft event for an active admin", async () => {
    asMember("admin");
    resolveScope.mockResolvedValue({ status: "event", event: draft });
    const response = await memberPaymentsRouter.request(path, { headers });
    expect(response.status).toBe(200);
    expect(readPage).toHaveBeenCalledWith({
      orgId: ORG_ID,
      profileId: SELF_PROFILE_ID,
      scope: { year: 2027, eventId: EVENT_ID },
    });
  });
});
