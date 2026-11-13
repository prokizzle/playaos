import { beforeEach, describe, expect, it, vi } from "vitest";

import * as fixtures from "./hidden-event-fixtures";

const validateApiKeyMock = vi.fn();
const updateMock = vi.fn();
const listMock = vi.fn();
const resolveMock = vi.fn();
const resolveEventScopeMock = vi.fn();
const activeYearMock = vi.fn();
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: resolveEventScopeMock,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
// No-scope requests read the configured active camp year, never the clock (ADR-132).
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: activeYearMock }));
const EVENT_ID = "abababab-abab-4bab-8bab-abababababab";
const event = {
  id: EVENT_ID,
  name: "Burn 2027",
  slug: "burn-2027",
  status: "published",
  startDate: "2027-08-29",
  endDate: null,
};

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

vi.mock("@playa-os/portal-data/shelters/payer-requests", () => ({
  requestPayerShelter: updateMock,
  listPendingPayerRequests: listMock,
  resolvePayerRequests: resolveMock,
}));
const { shelterPayerRequestsRouter: onboardingRouter } = await import("../shelter-payer-requests");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");

onboardingRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  resolveEventScopeMock.mockReset();
  resolveEventScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  activeYearMock.mockResolvedValue({ year: 2026 });
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
});

describe("payer request endpoints", () => {
  const id = "99999999-9999-4999-8999-999999999999";
  const headers = { ...ORG_KEY_ONLY, ...MEMBER_HEADER, "Content-Type": "application/json" };
  it("creates from authenticated member", async () => {
    asMember();
    updateMock.mockResolvedValue({ ok: true, value: { existingShelterId: null } });
    const response = await onboardingRouter.request("/shelters/payer-requests", {
      method: "POST",
      headers,
      body: JSON.stringify({ payerUserId: id, year: 2027 }),
    });
    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith({ orgId: ORG, userId: SELF_PROFILE_ID, payerUserId: id, year: 2027 });
  });
  it("gives a request with no year the configured camp year and the same response (playa-0i3qp.11.5.8)", async () => {
    asMember();
    updateMock.mockResolvedValue({ ok: true, value: { existingShelterId: null } });
    const response = await onboardingRouter.request("/shelters/payer-requests", {
      method: "POST",
      headers,
      body: JSON.stringify({ payerUserId: id }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ existingShelterId: null });
    expect(updateMock).toHaveBeenCalledWith({ orgId: ORG, userId: SELF_PROFILE_ID, payerUserId: id, year: 2026 });
  });
  it("lists only acting payer even for admin", async () => {
    listMock.mockResolvedValue([]);
    expect((await onboardingRouter.request("/shelters/payer-requests?year=2027", { headers })).status).toBe(200);
    expect(listMock).toHaveBeenCalledWith({ orgId: ORG, userId: SELF_PROFILE_ID, year: 2027 });
  });
  it("rejects requester identity in payload", async () => {
    expect(
      (
        await onboardingRouter.request("/shelters/payer-requests", {
          method: "POST",
          headers,
          body: JSON.stringify({ payerUserId: id, userId: id }),
        })
      ).status,
    ).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("requires member token for payer reads", async () => {
    expect((await onboardingRouter.request("/shelters/payer-requests", { headers: ORG_KEY_ONLY })).status).toBe(401);
  });
  it("requires member write scope", async () => {
    validateApiKeyMock.mockResolvedValue({ orgId: ORG, keyId: "k", scopes: ["members:read"], plan: "free" });
    expect(
      (
        await onboardingRouter.request("/shelters/payer-requests", {
          method: "POST",
          headers,
          body: JSON.stringify({ payerUserId: id }),
        })
      ).status,
    ).toBe(403);
  });
  it("maps capacity failure on resolution", async () => {
    resolveMock.mockResolvedValue({ ok: false, code: "conflict", error: "Shelter is at capacity" });
    expect(
      (
        await onboardingRouter.request("/shelters/payer-requests/resolve", {
          method: "POST",
          headers,
          body: JSON.stringify({ shelterId: id, decisions: [{ assignmentId: id, approved: true }] }),
        })
      ).status,
    ).toBe(409);
  });
});

describe("payer request event scope (ADR-132)", () => {
  const id = "99999999-9999-4999-8999-999999999999";
  const headers = { ...ORG_KEY_ONLY, ...MEMBER_HEADER, "Content-Type": "application/json" };
  it("creates an event payer request from an explicit eventId", async () => {
    asMember();
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    updateMock.mockResolvedValue({ ok: true, value: { existingShelterId: null } });
    const response = await onboardingRouter.request("/shelters/payer-requests", {
      method: "POST",
      headers,
      body: JSON.stringify({ payerUserId: id, eventId: EVENT_ID }),
    });
    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith({
      orgId: ORG,
      userId: SELF_PROFILE_ID,
      payerUserId: id,
      year: 2027,
      eventId: EVENT_ID,
    });
  });
  it("answers 403 EVENT_READ_ONLY when the request's event is archived (playa-0i3qp.11.2.33)", async () => {
    asMember();
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    updateMock.mockResolvedValue({ ok: false, code: "read_only", error: "This event is archived and read-only" });
    const response = await onboardingRouter.request("/shelters/payer-requests", {
      method: "POST",
      headers,
      body: JSON.stringify({ payerUserId: id, eventId: EVENT_ID }),
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
  });
  it("answers 403 EVENT_READ_ONLY when a resolution's event is archived (playa-0i3qp.11.2.33)", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    resolveMock.mockResolvedValue({ ok: false, code: "read_only", error: "This event is archived and read-only" });
    const response = await onboardingRouter.request("/shelters/payer-requests/resolve", {
      method: "POST",
      headers,
      body: JSON.stringify({ shelterId: id, eventId: EVENT_ID, decisions: [{ assignmentId: id, approved: true }] }),
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
  });
  it.each([
    ["POST /shelters/payer-requests", "/shelters/payer-requests", { payerUserId: id, eventId: EVENT_ID }],
    [
      "POST /shelters/payer-requests/resolve",
      "/shelters/payer-requests/resolve",
      { shelterId: id, eventId: EVENT_ID, decisions: [{ assignmentId: id, approved: true }] },
    ],
  ])("%s fast-fails an archived event before the payer write (playa-0i3qp.11.2.34)", async (_name, path, body) => {
    // Arrange
    asMember();
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, status: "archived" } });

    // Act
    const response = await onboardingRouter.request(path, { method: "POST", headers, body: JSON.stringify(body) });

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
    expect(updateMock).not.toHaveBeenCalled();
    expect(resolveMock).not.toHaveBeenCalled();
  });
  it("refuses a year-only payer request whose only event is archived (Q6)", async () => {
    // Arrange
    asMember();
    resolveEventScopeMock.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [{ ...event, status: "archived" }],
    });

    // Act
    const response = await onboardingRouter.request("/shelters/payer-requests", {
      method: "POST",
      headers,
      body: JSON.stringify({ payerUserId: id, year: 2027 }),
    });

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("keeps pending payer requests readable on an archived event", async () => {
    // Arrange
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, status: "archived" } });
    listMock.mockResolvedValue([]);

    // Act
    const res = await onboardingRouter.request(`/shelters/payer-requests?eventId=${EVENT_ID}`, { headers });

    // Assert
    expect(res.status).toBe(200);
  });
  it("lists an unambiguous year's event requests", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    listMock.mockResolvedValue([]);
    expect((await onboardingRouter.request("/shelters/payer-requests?year=2027", { headers })).status).toBe(200);
    expect(listMock).toHaveBeenCalledWith({ orgId: ORG, userId: SELF_PROFILE_ID, eventId: EVENT_ID });
  });
  it("lists an undated event's requests from eventId alone, without asking for a year", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
    listMock.mockResolvedValue([]);
    const res = await onboardingRouter.request(`/shelters/payer-requests?eventId=${EVENT_ID}`, { headers });
    expect(res.status).toBe(200);
    expect(listMock).toHaveBeenCalledWith({ orgId: ORG, userId: SELF_PROFILE_ID, eventId: EVENT_ID });
  });
  it("returns 409 EVENT_REQUIRED for an ambiguous year", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_required", year: 2027, candidates: [event] });
    const res = await onboardingRouter.request("/shelters/payer-requests?year=2027", { headers });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("EVENT_REQUIRED");
    expect(listMock).not.toHaveBeenCalled();
  });
  it("returns 404 for a foreign event on resolution", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });
    const res = await onboardingRouter.request("/shelters/payer-requests/resolve", {
      method: "POST",
      headers,
      body: JSON.stringify({ shelterId: id, eventId: EVENT_ID, decisions: [{ assignmentId: id, approved: true }] }),
    });
    expect(res.status).toBe(404);
    expect(resolveMock).not.toHaveBeenCalled();
  });
  it("returns an empty list without a scope when no camp year is configured", async () => {
    activeYearMock.mockResolvedValue(null);
    const res = await onboardingRouter.request("/shelters/payer-requests", { headers });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual([]);
    expect(listMock).not.toHaveBeenCalled();
  });
});

describe("GET payer requests hides draft events from non-admins (ADR-128, playa-0i3qp.11.127)", () => {
  const headers = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };
  const draft = { ...event, status: "draft" };
  it("answers a member's draft event like an unknown id", async () => {
    asMember();
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: draft });
    const res = await onboardingRouter.request(`/shelters/payer-requests?eventId=${EVENT_ID}`, { headers });
    expect(res.status).toBe(404);
    expect(listMock).not.toHaveBeenCalled();
  });
  it("still lists a draft event's requests for an active admin", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: draft });
    listMock.mockResolvedValue([]);
    const res = await onboardingRouter.request(`/shelters/payer-requests?eventId=${EVENT_ID}`, { headers });
    expect(res.status).toBe(200);
    expect(listMock).toHaveBeenCalledWith({ orgId: ORG, userId: SELF_PROFILE_ID, eventId: EVENT_ID });
  });
});

describe("POST payer-requests/resolve hides draft events from non-admins (ADR-128, playa-0i3qp.11.127)", () => {
  const id = "99999999-9999-4999-8999-999999999999";
  const headers = { ...ORG_KEY_ONLY, ...MEMBER_HEADER, "Content-Type": "application/json" };
  const draft = { ...event, status: "draft" };
  const send = () =>
    onboardingRouter.request("/shelters/payer-requests/resolve", {
      method: "POST",
      headers,
      body: JSON.stringify({ shelterId: id, eventId: EVENT_ID, decisions: [{ assignmentId: id, approved: true }] }),
    });
  it("answers a member's draft event like an unknown id, before the write", async () => {
    asMember();
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: draft });
    expect((await send()).status).toBe(404);
    expect(resolveMock).not.toHaveBeenCalled();
  });
  it("still resolves under a draft event for an active admin", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: draft });
    resolveMock.mockResolvedValue({ ok: true, value: { resolved: 1 } });
    expect((await send()).status).toBe(200);
    expect(resolveMock).toHaveBeenCalledWith(expect.objectContaining({ eventId: EVENT_ID }));
  });
});

describe("POST /shelters/payer-requests checks event visibility first (ADR-128, playa-0i3qp.11.127)", () => {
  const payerUserId = "99999999-9999-4999-8999-999999999999";
  it("answers a hidden draft, an unknown id, a mismatched year and an undated draft with one 404", async () => {
    resolveEventScopeMock.mockImplementation(fixtures.resolveHiddenEventFixture);
    const member = asMember();
    const responses: Array<readonly [Response, string]> = [];
    for (const [, params, sent] of fixtures.HIDDEN_EVENT_CASES) {
      const res = await onboardingRouter.request("/shelters/payer-requests", {
        method: "POST",
        headers: { ...ORG_KEY_ONLY, ...member, "Content-Type": "application/json" },
        body: JSON.stringify({ payerUserId, ...params }),
      });
      responses.push([res, sent]);
    }
    await fixtures.expectSameHiddenEvent404(responses);
    expect(updateMock).not.toHaveBeenCalled();
  });
});
