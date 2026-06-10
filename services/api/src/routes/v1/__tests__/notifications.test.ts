import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock validateApiKey + the notification query helpers before importing the
// router so the apiKeyAuth middleware and route handlers use our stubs
// instead of hitting the real DB.
const validateApiKeyMock = vi.fn();
const listNotificationsMock = vi.fn();
const getNotificationByIdMock = vi.fn();
const createNotificationMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listNotifications: listNotificationsMock,
    getNotificationById: getNotificationByIdMock,
    createNotification: createNotificationMock,
  };
});

const { notificationsRouter } = await import("../notifications");
const { errorHandler } = await import("../../../middleware/error-handler");
const { InvalidNotificationRecipientError } = await import("@playa-os/db");

notificationsRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-1111-1111-111111111111";
const OTHER_ORG_ID = "33333333-3333-3333-3333-333333333333";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

// A single notification-log row, as the query helpers return it (object).
const ROW = {
  id: "44444444-4444-4444-8444-444444444444",
  orgId: ORG_ID,
  userIds: ["55555555-5555-4555-9555-555555555555"],
  category: "admin_broadcast",
  title: "Hello",
  body: "World",
  data: { sent_by: "cccccccc" },
  status: "pending",
  sentAt: null,
  error: null,
  createdAt: "2026-06-09T00:00:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  // Default: a fully-scoped key for ORG_ID.
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
});

describe("GET /notifications", () => {
  it("returns the org's notification log entries", async () => {
    listNotificationsMock.mockResolvedValue([ROW]);
    const res = await notificationsRouter.request("/notifications", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toHaveLength(1);
    expect(json[0].id).toBe(ROW.id);
    expect(listNotificationsMock).toHaveBeenCalledWith(ORG_ID, {
      category: undefined,
      status: undefined,
      limit: 50,
      offset: 0,
    });
  });

  it("forwards category and status filters to the query", async () => {
    listNotificationsMock.mockResolvedValue([]);
    const res = await notificationsRouter.request("/notifications?category=admin_broadcast&status=sent", {
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(200);
    expect(listNotificationsMock).toHaveBeenCalledWith(ORG_ID, {
      category: "admin_broadcast",
      status: "sent",
      limit: 50,
      offset: 0,
    });
  });

  it("scopes the query to the API key's org", async () => {
    validateApiKeyMock.mockResolvedValueOnce({
      orgId: OTHER_ORG_ID,
      keyId: "22222222-2222-2222-2222-222222222222",
      scopes: ["members:read"],
      plan: "free",
    });
    listNotificationsMock.mockResolvedValue([]);
    await notificationsRouter.request("/notifications", { headers: AUTH_HEADER });
    expect(listNotificationsMock).toHaveBeenCalledWith(OTHER_ORG_ID, expect.anything());
  });

  it("returns 403 when the key lacks members:read scope", async () => {
    validateApiKeyMock.mockResolvedValueOnce({
      orgId: ORG_ID,
      keyId: "22222222-2222-2222-2222-222222222222",
      scopes: ["dues:read"],
      plan: "free",
    });
    const res = await notificationsRouter.request("/notifications", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });
});

describe("POST /notifications", () => {
  it("creates a notification log entry and returns 201", async () => {
    createNotificationMock.mockResolvedValue(ROW);
    const res = await notificationsRouter.request("/notifications", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({
        userIds: ["55555555-5555-4555-9555-555555555555"],
        category: "admin_broadcast",
        title: "Hello",
        body: "World",
      }),
    });
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.id).toBe(ROW.id);
    expect(createNotificationMock).toHaveBeenCalledWith({
      orgId: ORG_ID,
      userIds: ["55555555-5555-4555-9555-555555555555"],
      category: "admin_broadcast",
      title: "Hello",
      body: "World",
      data: undefined,
    });
  });

  it("returns 404 when a recipient is not in this org (cross-tenant guard)", async () => {
    createNotificationMock.mockRejectedValue(new InvalidNotificationRecipientError());
    const res = await notificationsRouter.request("/notifications", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({
        userIds: ["55555555-5555-4555-9555-555555555555"],
        category: "admin_broadcast",
        title: "Hello",
        body: "World",
      }),
    });
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toMatchObject({ code: "INVALID_RECIPIENT" });
  });

  it("returns 400 for an invalid body (missing title)", async () => {
    const res = await notificationsRouter.request("/notifications", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ userIds: [], category: "admin_broadcast", body: "World" }),
    });
    expect(res.status).toBe(400);
    expect(createNotificationMock).not.toHaveBeenCalled();
  });

  it("returns 403 when the key lacks members:write scope", async () => {
    validateApiKeyMock.mockResolvedValueOnce({
      orgId: ORG_ID,
      keyId: "22222222-2222-2222-2222-222222222222",
      scopes: ["members:read"],
      plan: "free",
    });
    const res = await notificationsRouter.request("/notifications", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({
        userIds: [],
        category: "admin_broadcast",
        title: "Hello",
        body: "World",
      }),
    });
    expect(res.status).toBe(403);
    expect(createNotificationMock).not.toHaveBeenCalled();
  });
});

describe("GET /notifications/:id", () => {
  it("returns a single notification log entry", async () => {
    getNotificationByIdMock.mockResolvedValue(ROW);
    const res = await notificationsRouter.request(`/notifications/${ROW.id}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.id).toBe(ROW.id);
    expect(getNotificationByIdMock).toHaveBeenCalledWith(ROW.id, ORG_ID);
  });

  it("returns 404 when the entry is not found in the org", async () => {
    getNotificationByIdMock.mockResolvedValue(undefined);
    const res = await notificationsRouter.request(`/notifications/${ROW.id}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});
