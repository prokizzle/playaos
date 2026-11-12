import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const updateMock = vi.fn();
const resolveEventScopeMock = vi.fn();
const activeYearMock = vi.fn();
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: resolveEventScopeMock,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, scoped: { startDate: string | null }) =>
    scoped.startDate ? Number(scoped.startDate.slice(0, 4)) : null,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
}));
// No-scope requests read the configured active camp year, never the clock (ADR-132).
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: activeYearMock }));
const EVENT_ID = "abababab-abab-4bab-8bab-abababababab";
const event = { id: EVENT_ID, name: "Burn 2027", slug: "burn-2027", startDate: "2027-08-29", endDate: null };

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

vi.mock("@playa-os/portal-data/shelters/admin-operations", () => ({ applyAdminShelterOperation: updateMock }));
const { sheltersAdminOperationsRouter: router } = await import("../shelters-admin-operations");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER } = await import("./member-token-helpers");
router.onError(errorHandler);
const orgId = "11111111-1111-4111-8111-111111111111";
const shelterId = "99999999-9999-4999-8999-999999999999";
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };
const body = { action: "placement", shelterId, mapX: 1, mapY: 2 };
const request = (payload = body, requestHeaders = headers) =>
  router.request("/admin/shelters/operations", {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify(payload),
  });
beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  validateApiKeyMock.mockResolvedValue({ orgId, keyId: "key", scopes: ["members:write"], plan: "free" });
  updateMock.mockResolvedValue({ success: true });
  resolveEventScopeMock.mockReset();
  resolveEventScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  activeYearMock.mockResolvedValue({ year: 2026 });
});
describe("admin shelter operations", () => {
  it("binds operations to the API key tenant", async () => {
    expect((await request()).status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(orgId, body, {});
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
  });
  it("requires administrator session", async () => {
    asMember();
    expect((await request()).status).toBe(403);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("requires write scope", async () => {
    validateApiKeyMock.mockResolvedValue({ orgId, keyId: "key", scopes: ["members:read"], plan: "free" });
    expect((await request()).status).toBe(403);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("rejects malformed coordinates before dispatch", async () => {
    expect((await request({ ...body, mapX: 0.5 })).status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });
});

describe("admin shelter operations event scope (ADR-132)", () => {
  it("dispatches an explicit event by identity", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    const payload = { ...body, eventId: EVENT_ID };
    expect((await request(payload)).status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(orgId, payload, { eventId: EVENT_ID });
  });
  it("reaches an undated event without a year", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
    const payload = { ...body, eventId: EVENT_ID };
    expect((await request(payload)).status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(orgId, payload, { eventId: EVENT_ID });
  });
  it("resolves an unambiguous create-data year to its single event", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    const payload = {
      action: "create",
      ownerUserId: shelterId,
      data: { shelterType: "tent", maxOccupants: 2, year: 2027 },
    };
    expect((await request(payload as never)).status).toBe(200);
    expect(resolveEventScopeMock).toHaveBeenCalledWith({ orgId, year: 2027, eventId: undefined });
    expect(updateMock).toHaveBeenCalledWith(orgId, payload, { eventId: EVENT_ID, year: 2027 });
  });
  it("resolves a create with no scope through the configured active year, not the clock", async () => {
    // The active year's sole event is that year's camp year (#2487 review).
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, startDate: "2026-08-30" } });
    const payload = { action: "create", ownerUserId: shelterId, data: { shelterType: "tent", maxOccupants: 2 } };
    expect((await request(payload as never)).status).toBe(200);
    expect(resolveEventScopeMock).toHaveBeenCalledWith({ orgId, year: 2026, eventId: undefined });
    expect(updateMock).toHaveBeenCalledWith(orgId, payload, { eventId: EVENT_ID, year: 2026 });
  });
  it("keeps a no-scope create annual when the active year has no event", async () => {
    const payload = { action: "create", ownerUserId: shelterId, data: { shelterType: "tent", maxOccupants: 2 } };
    expect((await request(payload as never)).status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(orgId, payload, { year: 2026 });
  });
  it("returns 400 for a no-scope create when no active year is configured", async () => {
    activeYearMock.mockResolvedValue(null);
    const payload = { action: "create", ownerUserId: shelterId, data: { shelterType: "tent", maxOccupants: 2 } };
    expect((await request(payload as never)).status).toBe(400);
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("returns 409 EVENT_REQUIRED for a no-scope create when the active year has several events", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_required", year: 2026, candidates: [event] });
    const payload = { action: "create", ownerUserId: shelterId, data: { shelterType: "tent", maxOccupants: 2 } };
    const res = await request(payload as never);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("EVENT_REQUIRED");
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("returns 409 EVENT_REQUIRED for an ambiguous year", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_required", year: 2027, candidates: [event] });
    const res = await request({ ...body, year: 2027 } as never);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("EVENT_REQUIRED");
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("returns 404 for a foreign event", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });
    expect((await request({ ...body, eventId: EVENT_ID } as never)).status).toBe(404);
    expect(updateMock).not.toHaveBeenCalled();
  });
});

describe("admin shelter operations on an archived event (ADR-128)", () => {
  const archived = { ...event, status: "archived" };
  const createPayload = {
    action: "create",
    ownerUserId: shelterId,
    data: { shelterType: "tent", maxOccupants: 2, year: 2027 },
  };

  it("refuses a create whose year resolves to an archived event with 403 EVENT_READ_ONLY", async () => {
    // Arrange
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: archived });

    // Act
    const res = await request(createPayload as never);

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("refuses an id-keyed action on an archived event with 403 EVENT_READ_ONLY", async () => {
    // Arrange
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: archived });

    // Act
    const res = await request({ ...body, eventId: EVENT_ID } as never);

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("still dispatches an id-keyed action on a published event", async () => {
    // Arrange
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, status: "published" } });
    const payload = { ...body, eventId: EVENT_ID };

    // Act
    const res = await request(payload as never);

    // Assert
    expect(res.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(orgId, payload, { eventId: EVENT_ID });
  });
});
