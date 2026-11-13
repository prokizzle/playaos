import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const updateMock = vi.fn();
const listMock = vi.fn();
const resolveMock = vi.fn();
const resolveEventScopeMock = vi.fn();

vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: resolveEventScopeMock,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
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

vi.mock("@playa-os/portal-data/shelters/social", () => ({
  requestShelterJoin: updateMock,
  listShelterInviteCandidates: listMock,
  searchShelterMembers: listMock,
  previewShelterJoin: listMock,
  decideShelterJoin: resolveMock,
  ShelterSocialError: class extends Error {},
}));
const { shelterSocialRouter: onboardingRouter } = await import("../shelter-social");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");

onboardingRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const EVENT_ID = "abababab-abab-4bab-8bab-abababababab";
const event = {
  id: EVENT_ID,
  name: "Burn 2027",
  slug: "burn-2027",
  startDate: "2027-08-29",
  endDate: null,
  status: "published",
};

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  resolveEventScopeMock.mockReset();
  resolveEventScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
});

describe("shelter social authorization", () => {
  const id = "99999999-9999-4999-8999-999999999999";
  const headers = { ...ORG_KEY_ONLY, ...MEMBER_HEADER, "Content-Type": "application/json" };
  it("pins join request to acting member", async () => {
    asMember();
    updateMock.mockResolvedValue({ id });
    expect((await onboardingRouter.request(`/shelters/${id}/request-join`, { method: "POST", headers })).status).toBe(
      200,
    );
    expect(updateMock).toHaveBeenCalledWith({
      orgId: ORG,
      userId: SELF_PROFILE_ID,
      shelterId: id,
      eventId: undefined,
      hideDrafts: true,
    });
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
  });
  it("requires member session for private invitation candidates", async () => {
    expect(
      (await onboardingRouter.request(`/shelters/${id}/invite-candidates`, { headers: ORG_KEY_ONLY })).status,
    ).toBe(401);
    expect(listMock).not.toHaveBeenCalled();
  });
  it("allows signed preview without member session but binds org key", async () => {
    listMock.mockResolvedValue({ shelterName: "Tent", requesterName: "Member", status: "pending" });
    expect(
      (await onboardingRouter.request("/shelters/join-requests/preview?token=signed", { headers: ORG_KEY_ONLY }))
        .status,
    ).toBe(200);
    expect(listMock).toHaveBeenCalledWith({ orgId: ORG, token: "signed" });
  });
  it("allows signed decision with org key and validates boolean decision", async () => {
    resolveMock.mockResolvedValue({ success: true, status: "confirmed" });
    const options = {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body: JSON.stringify({ token: "signed", approved: true }),
    };
    expect((await onboardingRouter.request("/shelters/join-requests/decision", options)).status).toBe(200);
    expect(resolveMock).toHaveBeenCalledWith({ orgId: ORG, token: "signed", approved: true });
    expect(
      (
        await onboardingRouter.request("/shelters/join-requests/decision", {
          ...options,
          body: JSON.stringify({ token: "signed", approved: "yes" }),
        })
      ).status,
    ).toBe(400);
  });
  it("requires write scope for confirmation", async () => {
    validateApiKeyMock.mockResolvedValue({ orgId: ORG, keyId: "k", scopes: ["members:read"], plan: "free" });
    expect(
      (
        await onboardingRouter.request("/shelters/join-requests/decision", {
          method: "POST",
          headers,
          body: JSON.stringify({ token: "signed", approved: true }),
        })
      ).status,
    ).toBe(403);
  });
});

it("search returns only same-camp names through acting member context", async () => {
  listMock.mockResolvedValue([{ id: "member", name: "Casey" }]);
  const response = await onboardingRouter.request("/shelters/member-search?q=Casey", {
    headers: { ...ORG_KEY_ONLY, ...asMember() },
  });
  expect(response.status).toBe(200);
  expect(listMock).toHaveBeenCalledWith({ orgId: ORG, userId: SELF_PROFILE_ID, q: "Casey" });
});

describe("shelter social event scope (ADR-132)", () => {
  const id = "99999999-9999-4999-8999-999999999999";
  const headers = { ...ORG_KEY_ONLY, ...MEMBER_HEADER, "Content-Type": "application/json" };
  it("passes an explicit event to the join request", async () => {
    asMember();
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    updateMock.mockResolvedValue({ id });
    const res = await onboardingRouter.request(`/shelters/${id}/request-join?eventId=${EVENT_ID}`, {
      method: "POST",
      headers,
    });
    expect(res.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith({
      orgId: ORG,
      userId: SELF_PROFILE_ID,
      shelterId: id,
      eventId: EVENT_ID,
      hideDrafts: true,
    });
  });
  it("answers 403 EVENT_READ_ONLY when the join request's event is archived (playa-0i3qp.11.2.33)", async () => {
    asMember();
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
    updateMock.mockRejectedValue(new EventReadOnlyError(EVENT_ID));
    const res = await onboardingRouter.request(`/shelters/${id}/request-join?eventId=${EVENT_ID}`, {
      method: "POST",
      headers,
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
  });
  it("fast-fails a join request on an archived event before the social write (playa-0i3qp.11.2.34)", async () => {
    // Arrange
    asMember();
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, status: "archived" } });

    // Act
    const res = await onboardingRouter.request(`/shelters/${id}/request-join?eventId=${EVENT_ID}`, {
      method: "POST",
      headers,
    });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("refuses a year-only join request whose only event is archived (Q6)", async () => {
    // Arrange
    asMember();
    resolveEventScopeMock.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [{ ...event, status: "archived" }],
    });

    // Act
    const res = await onboardingRouter.request(`/shelters/${id}/request-join?year=2027`, { method: "POST", headers });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("keeps invite candidates readable on an archived event", async () => {
    // Arrange
    asMember();
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, status: "archived" } });
    listMock.mockResolvedValue([]);

    // Act
    const res = await onboardingRouter.request(`/shelters/${id}/invite-candidates?eventId=${EVENT_ID}`, { headers });

    // Assert
    expect(res.status).toBe(200);
  });
  it("resolves an unambiguous year for invite candidates", async () => {
    asMember();
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    listMock.mockResolvedValue([]);
    const res = await onboardingRouter.request(`/shelters/${id}/invite-candidates?year=2027`, { headers });
    expect(res.status).toBe(200);
    expect(listMock).toHaveBeenCalledWith({
      orgId: ORG,
      userId: SELF_PROFILE_ID,
      shelterId: id,
      eventId: EVENT_ID,
      hideDrafts: true,
    });
  });
  it("returns 409 EVENT_REQUIRED for an ambiguous year", async () => {
    asMember();
    resolveEventScopeMock.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [event, { ...event, id: "77777777-7777-4777-8777-777777777777", slug: "burn-2027-b" }],
    });
    const res = await onboardingRouter.request(`/shelters/${id}/request-join?year=2027`, { method: "POST", headers });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("EVENT_REQUIRED");
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("returns 404 for a foreign event", async () => {
    asMember();
    resolveEventScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });
    const res = await onboardingRouter.request(`/shelters/${id}/invite-candidates?eventId=${EVENT_ID}`, { headers });
    expect(res.status).toBe(404);
    expect(listMock).not.toHaveBeenCalled();
  });
});

describe("shelter social hides draft events from non-admins (ADR-128, playa-0i3qp.11.127)", () => {
  const id = "99999999-9999-4999-8999-999999999999";
  const headers = { ...ORG_KEY_ONLY, ...MEMBER_HEADER, "Content-Type": "application/json" };
  const draft = { ...event, status: "draft" };
  const requestJoin = () =>
    onboardingRouter.request(`/shelters/${id}/request-join?eventId=${EVENT_ID}`, { method: "POST", headers });
  const candidates = () =>
    onboardingRouter.request(`/shelters/${id}/invite-candidates?eventId=${EVENT_ID}`, { headers });
  it("answers a member's join request under a draft event like an unknown id", async () => {
    asMember();
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: draft });
    expect((await requestJoin()).status).toBe(404);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("answers a member's invite candidates under a draft event like an unknown id", async () => {
    asMember();
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: draft });
    expect((await candidates()).status).toBe(404);
    expect(listMock).not.toHaveBeenCalled();
  });
  it("still serves both under a draft event for an active admin", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: draft });
    updateMock.mockResolvedValue({ id });
    listMock.mockResolvedValue([]);
    expect((await requestJoin()).status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({ eventId: EVENT_ID }));
    expect((await candidates()).status).toBe(200);
    expect(listMock).toHaveBeenCalledWith(expect.objectContaining({ eventId: EVENT_ID }));
  });
});
