import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const updateMock = vi.fn();
const getActiveYearMock = vi.fn();

vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: getActiveYearMock }));
const resolveEventScopeMock = vi.fn();
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: (...args: unknown[]) => resolveEventScopeMock(...args),
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));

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

vi.mock("@playa-os/portal-data/members/onboarding-update", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-data/members/onboarding-update")>();
  return { ...actual, updateMemberOnboarding: updateMock };
});
const { memberOnboardingRouter: onboardingRouter } = await import("../member-onboarding");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");

onboardingRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };

beforeEach(() => {
  vi.clearAllMocks();
  getActiveYearMock.mockResolvedValue({ year: 2029 });
  resolveEventScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  asAdmin();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:write"],
    plan: "free",
  });
});

describe("PATCH member onboarding", () => {
  const url = "/members/me/onboarding";
  const headers = { ...ORG_KEY_ONLY, ...MEMBER_HEADER, "Content-Type": "application/json" };
  it("binds profile and org to authenticated member", async () => {
    asMember();
    updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: 2028 } });
    const payload = { firstName: "Casey", transportMode: "private_plane", year: 2028 };
    expect(
      (await onboardingRouter.request(url, { method: "PATCH", headers, body: JSON.stringify(payload) })).status,
    ).toBe(200);
    expect(updateMock).toHaveBeenCalledWith({ orgId: ORG, profileId: SELF_PROFILE_ID, payload, year: 2028 });
  });
  it("defaults the year to the configured camp year, or null with none (ADR-132)", async () => {
    asMember();
    updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: 2029 } });
    const payload = { attendanceResponse: "attending" };
    const patch = () => onboardingRouter.request(url, { method: "PATCH", headers, body: JSON.stringify(payload) });
    expect((await patch()).status).toBe(200);
    expect(updateMock).toHaveBeenLastCalledWith({ orgId: ORG, profileId: SELF_PROFILE_ID, payload, year: 2029 });
    getActiveYearMock.mockResolvedValue(null);
    await patch();
    expect(updateMock).toHaveBeenLastCalledWith({ orgId: ORG, profileId: SELF_PROFILE_ID, payload, year: null });
  });
  it("writes participation fields to the event a year resolves to, never the legacy year (playa-0i3qp.11.100)", async () => {
    asMember();
    resolveEventScopeMock.mockResolvedValueOnce({
      status: "event",
      event: { id: "55555555-5555-4555-8555-555555555555", status: "published", startDate: "2029-08-24" },
    });
    updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: null } });
    const payload = { attendanceResponse: "attending" };
    const res = await onboardingRouter.request(url, { method: "PATCH", headers, body: JSON.stringify(payload) });
    expect(res.status).toBe(200);
    expect(updateMock).toHaveBeenLastCalledWith({
      orgId: ORG,
      profileId: SELF_PROFILE_ID,
      payload,
      year: 2029,
      eventId: "55555555-5555-4555-8555-555555555555",
    });
  });
  it("writes an undated event's participation by its identity alone, with no year (PR #2478 review)", async () => {
    asMember();
    const eventId = "55555555-5555-4555-8555-555555555555";
    resolveEventScopeMock.mockResolvedValueOnce({
      status: "event",
      event: { id: eventId, status: "published", startDate: null },
    });
    updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: null } });
    const payload = { eventId, attendanceResponse: "attending" };
    const res = await onboardingRouter.request(url, { method: "PATCH", headers, body: JSON.stringify(payload) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ profileId: SELF_PROFILE_ID, year: null });
    expect(updateMock).toHaveBeenLastCalledWith({
      orgId: ORG,
      profileId: SELF_PROFILE_ID,
      payload,
      year: null,
      eventId,
    });
  });
  it("still refuses a write to an archived event sent by identity alone", async () => {
    asMember();
    const eventId = "55555555-5555-4555-8555-555555555555";
    resolveEventScopeMock.mockResolvedValueOnce({
      status: "event",
      event: { id: eventId, status: "archived", startDate: null },
    });
    const payload = { eventId, attendanceResponse: "attending" };
    const res = await onboardingRouter.request(url, { method: "PATCH", headers, body: JSON.stringify(payload) });
    expect(res.status).toBe(403);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("reports the requested year for an unmapped event's participation write (PR #2478 review)", async () => {
    asMember();
    resolveEventScopeMock.mockResolvedValueOnce({
      status: "event",
      event: { id: "55555555-5555-4555-8555-555555555555", status: "published", startDate: "2029-08-24" },
    });
    // The writer reports only a legacy mapping's year, which an unmapped event lacks.
    updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: null } });
    const payload = { attendanceResponse: "attending", year: 2029 };
    const res = await onboardingRouter.request(url, { method: "PATCH", headers, body: JSON.stringify(payload) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ profileId: SELF_PROFILE_ID, year: 2029 });
  });
  it("does not resolve an event scope for a profile-only update", async () => {
    asMember();
    updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: null } });
    const payload = { firstName: "Casey" };
    const res = await onboardingRouter.request(url, { method: "PATCH", headers, body: JSON.stringify(payload) });
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(updateMock).toHaveBeenLastCalledWith({ orgId: ORG, profileId: SELF_PROFILE_ID, payload, year: 2029 });
    // A profile-only receipt is the writer's, unchanged.
    expect(await res.json()).toEqual({ profileId: SELF_PROFILE_ID, year: null });
  });
  it.each([
    {},
    { year: 2028 },
    { eventId: "55555555-5555-4555-8555-555555555555" },
    { role: "admin" },
    { profileId: SELF_PROFILE_ID, onboardingPasswordDone: true },
    { transportMode: "flying" },
    { attendanceResponse: "yes" },
  ])("rejects invalid or privileged fields %j", async (payload) => {
    expect(
      (await onboardingRouter.request(url, { method: "PATCH", headers, body: JSON.stringify(payload) })).status,
    ).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("requires member authentication", async () => {
    expect(
      (
        await onboardingRouter.request(url, {
          method: "PATCH",
          headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
          body: JSON.stringify({ onboardingPasswordDone: true }),
        })
      ).status,
    ).toBe(401);
  });
  it("requires members write scope", async () => {
    validateApiKeyMock.mockResolvedValue({ orgId: ORG, keyId: "k", scopes: ["members:read"], plan: "free" });
    expect(
      (
        await onboardingRouter.request(url, {
          method: "PATCH",
          headers,
          body: JSON.stringify({ shelterWizardDone: true }),
        })
      ).status,
    ).toBe(403);
  });
  it.each([
    ["validation", 400],
    ["not_found", 404],
  ])("maps %s errors", async (code, status) => {
    updateMock.mockResolvedValue({ ok: false, code, error: "missing" });
    expect(
      (
        await onboardingRouter.request(url, {
          method: "PATCH",
          headers,
          body: JSON.stringify({ shelterWizardDone: true }),
        })
      ).status,
    ).toBe(status);
  });
});
