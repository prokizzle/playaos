import { beforeEach, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const updateMock = vi.fn();
const resolveEventScopeMock = vi.fn();
const getActiveYearMock = vi.fn();

vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: resolveEventScopeMock,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: getActiveYearMock }));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
  };
});

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

vi.mock("@playa-os/portal-data/members/bikes", () => ({
  getMemberFleetStatus: updateMock,
  reserveMemberFleetBike: updateMock,
  MemberBikeError: class extends Error {},
}));
const { memberBikesRouter: onboardingRouter } = await import("../member-bikes");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, SELF_PROFILE_ID } = await import("./member-token-helpers");

onboardingRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };

const EVENT_ID = "33333333-3333-4333-8333-333333333333";
const event = { id: EVENT_ID, name: "Main", slug: "main", status: "published", startDate: "2027-08-29" };
const memberHeaders = () => ({ ...ORG_KEY_ONLY, ...asMember() });
const reserve = (body: Record<string, unknown>) =>
  onboardingRouter.request("/members/me/bikes", {
    method: "POST",
    headers: { ...memberHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  resolveEventScopeMock.mockReset();
  getActiveYearMock.mockReset();
  getActiveYearMock.mockResolvedValue({ year: 2026 });
  resolveEventScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  asAdmin();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
});

it("pins fleet reads to acting member and explicit year", async () => {
  updateMock.mockResolvedValue({ bikeTypes: [], rental: null, hasSignedWaiver: false, year: 2028 });
  expect(
    (await onboardingRouter.request("/members/me/bikes?year=2028", { headers: { ...ORG_KEY_ONLY, ...asMember() } }))
      .status,
  ).toBe(200);
  expect(updateMock).toHaveBeenCalledWith({ orgId: ORG, profileId: SELF_PROFILE_ID, year: 2028 });
});
it("requires session for fleet reads", async () => {
  expect((await onboardingRouter.request("/members/me/bikes", { headers: ORG_KEY_ONLY })).status).toBe(401);
  expect(updateMock).not.toHaveBeenCalled();
});
it("rejects caller-supplied member identity on reservation", async () => {
  expect(
    (
      await onboardingRouter.request("/members/me/bikes", {
        method: "POST",
        headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
        body: JSON.stringify({ bikeTypeId: SELF_PROFILE_ID, memberId: SELF_PROFILE_ID }),
      })
    ).status,
  ).toBe(400);
  expect(updateMock).not.toHaveBeenCalled();
});

it("reads the configured camp year's annual path when no scope is sent", async () => {
  updateMock.mockResolvedValue({ bikeTypes: [], rental: null, hasSignedWaiver: false, year: 2026, eventId: null });
  expect((await onboardingRouter.request("/members/me/bikes", { headers: memberHeaders() })).status).toBe(200);
  expect(resolveEventScopeMock).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG, year: 2026 }));
  expect(updateMock).toHaveBeenCalledWith({ orgId: ORG, profileId: SELF_PROFILE_ID, year: 2026 });
});
// Before: the annual path for 2026, which misses the event's bike waiver and active rentals.
const event2026 = { ...event, startDate: "2026-08-30" };
it("reads the configured year's event when no scope is sent and that year has one", async () => {
  resolveEventScopeMock.mockResolvedValue({ status: "event", event: event2026 });
  expect((await onboardingRouter.request("/members/me/bikes", { headers: memberHeaders() })).status).toBe(200);
  expect(updateMock).toHaveBeenCalledWith({ orgId: ORG, profileId: SELF_PROFILE_ID, year: 2026, eventId: EVENT_ID });
});
it("reserves in the configured year's event when no scope is sent and that year has one", async () => {
  resolveEventScopeMock.mockResolvedValue({ status: "event", event: event2026 });
  updateMock.mockResolvedValue({ id: "r1", status: "pending_waiver", depositAmount: null, waiverSigned: false });
  expect((await reserve({ bikeTypeId: SELF_PROFILE_ID })).status).toBe(201);
  expect(updateMock).toHaveBeenCalledWith({
    bikeTypeId: SELF_PROFILE_ID,
    year: 2026,
    eventId: EVENT_ID,
    orgId: ORG,
    profileId: SELF_PROFILE_ID,
  });
});
it("400s without reading bikes when no scope is sent and no camp year is configured", async () => {
  getActiveYearMock.mockResolvedValue(null);
  expect((await onboardingRouter.request("/members/me/bikes", { headers: memberHeaders() })).status).toBe(400);
  expect(updateMock).not.toHaveBeenCalled();
});
it("reads an explicit event, labelled with its start year", async () => {
  resolveEventScopeMock.mockResolvedValue({ status: "event", event });
  updateMock.mockResolvedValue({ bikeTypes: [], rental: null, hasSignedWaiver: false, year: 2027, eventId: EVENT_ID });
  const res = await onboardingRouter.request(`/members/me/bikes?eventId=${EVENT_ID}`, { headers: memberHeaders() });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ eventId: EVENT_ID, year: 2027 });
  expect(updateMock).toHaveBeenCalledWith({ orgId: ORG, profileId: SELF_PROFILE_ID, year: 2027, eventId: EVENT_ID });
});
it("409s with EVENT_REQUIRED when the year matches several events, reading nothing", async () => {
  resolveEventScopeMock.mockResolvedValue({
    status: "event_required",
    year: 2027,
    candidates: [{ ...event, endDate: null }],
  });
  const res = await onboardingRouter.request("/members/me/bikes?year=2027", { headers: memberHeaders() });
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2027 } });
  expect(updateMock).not.toHaveBeenCalled();
});
it("404s for an event outside the org", async () => {
  resolveEventScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });
  expect(
    (await onboardingRouter.request(`/members/me/bikes?eventId=${EVENT_ID}`, { headers: memberHeaders() })).status,
  ).toBe(404);
  expect(updateMock).not.toHaveBeenCalled();
});
it("400s an admin whose year and eventId disagree, and 404s a member so a hidden event is not confirmed", async () => {
  resolveEventScopeMock.mockResolvedValue({ status: "year_mismatch", eventId: EVENT_ID, year: 2026 });
  const url = `/members/me/bikes?eventId=${EVENT_ID}&year=2026`;
  expect((await onboardingRouter.request(url, { headers: { ...ORG_KEY_ONLY, ...asAdmin() } })).status).toBe(400);
  expect((await onboardingRouter.request(url, { headers: memberHeaders() })).status).toBe(404);
  expect(updateMock).not.toHaveBeenCalled();
});
it("hides a draft event from a member's fleet read and reservation, writing nothing", async () => {
  resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, status: "draft" } });
  expect(
    (await onboardingRouter.request(`/members/me/bikes?eventId=${EVENT_ID}`, { headers: memberHeaders() })).status,
  ).toBe(404);
  expect((await reserve({ bikeTypeId: SELF_PROFILE_ID, eventId: EVENT_ID })).status).toBe(404);
  expect(updateMock).not.toHaveBeenCalled();
});
it("lists only published events in a member's EVENT_REQUIRED, and keeps drafts for an admin", async () => {
  const draft = { ...event, id: "44444444-4444-4444-8444-444444444444", status: "draft", endDate: null };
  resolveEventScopeMock.mockResolvedValue({
    status: "event_required",
    year: 2027,
    candidates: [{ ...event, endDate: null }, draft],
  });
  const asMemberRes = await onboardingRouter.request("/members/me/bikes?year=2027", { headers: memberHeaders() });
  expect(asMemberRes.status).toBe(409);
  const memberBody = (await asMemberRes.json()) as { details: { candidates: { id: string }[] } };
  expect(memberBody.details.candidates.map((candidate) => candidate.id)).toEqual([EVENT_ID]);
  const asAdminRes = await onboardingRouter.request("/members/me/bikes?year=2027", {
    headers: { ...ORG_KEY_ONLY, ...asAdmin() },
  });
  const adminBody = (await asAdminRes.json()) as { details: { candidates: { id: string }[] } };
  expect(adminBody.details.candidates.map((candidate) => candidate.id)).toEqual([EVENT_ID, draft.id]);
  expect(updateMock).not.toHaveBeenCalled();
});
it("lets an admin read a draft event's fleet", async () => {
  resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, status: "draft" } });
  updateMock.mockResolvedValue({ bikeTypes: [], rental: null, hasSignedWaiver: false, year: 2027, eventId: EVENT_ID });
  const res = await onboardingRouter.request(`/members/me/bikes?eventId=${EVENT_ID}`, {
    headers: { ...ORG_KEY_ONLY, ...asAdmin() },
  });
  expect(res.status).toBe(200);
});
it("reserves in an explicit event with the event's id and year", async () => {
  resolveEventScopeMock.mockResolvedValue({ status: "event", event });
  updateMock.mockResolvedValue({ id: "r1", status: "pending_waiver", depositAmount: null, waiverSigned: false });
  expect((await reserve({ bikeTypeId: SELF_PROFILE_ID, eventId: EVENT_ID })).status).toBe(201);
  expect(updateMock).toHaveBeenCalledWith({
    bikeTypeId: SELF_PROFILE_ID,
    year: 2027,
    eventId: EVENT_ID,
    orgId: ORG,
    profileId: SELF_PROFILE_ID,
  });
});
it("refuses a reservation in an archived event with EVENT_READ_ONLY", async () => {
  resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, status: "archived" } });
  const res = await reserve({ bikeTypeId: SELF_PROFILE_ID, eventId: EVENT_ID });
  expect(res.status).toBe(403);
  expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
  expect(updateMock).not.toHaveBeenCalled();
});
it("maps the event writer's conflict and not-taking-part errors", async () => {
  const { ConflictError, ValidationError } = await import("@playa-os/portal-infra/errors");
  resolveEventScopeMock.mockResolvedValue({ status: "event", event });
  updateMock.mockRejectedValueOnce(new ConflictError("You already have an active bike reservation"));
  expect((await reserve({ bikeTypeId: SELF_PROFILE_ID, eventId: EVENT_ID })).status).toBe(409);
  updateMock.mockRejectedValueOnce(new ValidationError("You are not taking part in this event"));
  expect((await reserve({ bikeTypeId: SELF_PROFILE_ID, eventId: EVENT_ID })).status).toBe(400);
});
