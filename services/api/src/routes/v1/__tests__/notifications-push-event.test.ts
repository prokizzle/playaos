import { beforeEach, describe, expect, it, vi } from "vitest";

// playa-0i3qp.11.4.10: the admin push and its history take an optional eventId, resolved in the
// key's org. Without one they stay camp-wide; another org's event is 404 and nothing is queued.
const validateApiKeyMock = vi.fn();
const resolveEventScopeMock = vi.fn();
const dispatchAdminPushMock = vi.fn();
const adminPushHistoryMock = vi.fn();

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
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/org/event-scope", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/portal-data/org/event-scope")>(
    "@playa-os/portal-data/org/event-scope",
  )),
  resolveEventScope: resolveEventScopeMock,
}));
vi.mock("@playa-os/portal-data/notifications/admin-dispatch", () => ({
  dispatchAdminPush: dispatchAdminPushMock,
  adminPushHistory: adminPushHistoryMock,
}));

const { notificationsRouter } = await import("../notifications");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER } = await import("./member-token-helpers");
const { NotFoundError: PortalNotFoundError } = await import("@playa-os/portal-infra/errors");

notificationsRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const event = { id: EVENT_ID, name: "Main", slug: "main", status: "published", startDate: "2027-08-29" };
const HEADERS = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };
const message = { audience: "all", title: "Gate opens", body: "Bring your pass" };
const dispatch = (body: Record<string, unknown>, headers: Record<string, string> = HEADERS) =>
  notificationsRouter.request("/notifications/dispatch", { method: "POST", headers, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: "33333333-3333-4333-8333-333333333333",
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
  dispatchAdminPushMock.mockResolvedValue({ queued: true, recipientCount: 2 });
  adminPushHistoryMock.mockResolvedValue({ notifications: [], total: 0 });
});

describe("POST /notifications/dispatch with an event", () => {
  it("pushes to the resolved event in the key's org", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });

    const res = await dispatch({ ...message, eventId: EVENT_ID });

    expect(res.status).toBe(202);
    expect(resolveEventScopeMock).toHaveBeenCalledWith({ orgId: ORG_ID, year: undefined, eventId: EVENT_ID });
    expect(dispatchAdminPushMock).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG_ID, eventId: EVENT_ID }));
  });

  it("allows an archived or draft event, since a push writes no event data", async () => {
    for (const status of ["archived", "draft"]) {
      resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event: { ...event, status } });
      expect((await dispatch({ ...message, eventId: EVENT_ID })).status).toBe(202);
    }
  });

  it("404s another org's event, queueing nothing", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });

    const res = await dispatch({ ...message, eventId: EVENT_ID });

    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "NOT_FOUND" });
    expect(dispatchAdminPushMock).not.toHaveBeenCalled();
  });

  it("maps the writer's own event NotFound to 404", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    dispatchAdminPushMock.mockRejectedValueOnce(new PortalNotFoundError("Event", EVENT_ID));

    expect((await dispatch({ ...message, eventId: EVENT_ID })).status).toBe(404);
  });

  it("stays camp-wide without an eventId, resolving nothing", async () => {
    expect((await dispatch(message)).status).toBe(202);
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(dispatchAdminPushMock).toHaveBeenCalledWith(expect.objectContaining({ eventId: undefined }));
  });

  it("rejects a year: the whole camp and one event are different audiences", async () => {
    const res = await dispatch({ ...message, year: 2027 });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION" });
    expect(dispatchAdminPushMock).not.toHaveBeenCalled();
  });

  it("is admin-only, event or not", async () => {
    asMember();
    expect((await dispatch({ ...message, eventId: EVENT_ID })).status).toBe(403);
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
  });
});

describe("GET /notifications/history with an event", () => {
  it("reads one event's pushes", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });

    const res = await notificationsRouter.request(`/notifications/history?eventId=${EVENT_ID}`, { headers: HEADERS });

    expect(res.status).toBe(200);
    expect(adminPushHistoryMock).toHaveBeenCalledWith(ORG_ID, { limit: 50, offset: 0, eventId: EVENT_ID });
  });

  it("404s another org's event", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });

    const res = await notificationsRouter.request(`/notifications/history?eventId=${EVENT_ID}`, { headers: HEADERS });

    expect(res.status).toBe(404);
    expect(adminPushHistoryMock).not.toHaveBeenCalled();
  });

  it("rejects a year rather than return the whole camp's history", async () => {
    const res = await notificationsRouter.request("/notifications/history?year=2027", { headers: HEADERS });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION" });
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(adminPushHistoryMock).not.toHaveBeenCalled();
  });

  it("reads the whole camp without an eventId", async () => {
    await notificationsRouter.request("/notifications/history", { headers: HEADERS });
    expect(adminPushHistoryMock).toHaveBeenCalledWith(ORG_ID, { limit: 50, offset: 0, eventId: undefined });
  });
});
