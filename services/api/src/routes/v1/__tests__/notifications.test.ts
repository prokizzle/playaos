import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock validateApiKey + the notification query helpers before importing the
// router so the apiKeyAuth middleware and route handlers use our stubs
// instead of hitting the real DB.
const validateApiKeyMock = vi.fn();
const listNotificationsMock = vi.fn();
const getNotificationByIdMock = vi.fn();
const createNotificationMock = vi.fn();
const getMemberInboxMock = vi.fn();
const markMemberInboxReadMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    listNotifications: listNotificationsMock,
    getNotificationById: getNotificationByIdMock,
    createNotification: createNotificationMock,
    getMemberInbox: getMemberInboxMock,
    markMemberInboxRead: markMemberInboxReadMock,
  };
});

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const { notificationsRouter } = await import("../notifications");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import("./member-token-helpers");
const { InvalidNotificationRecipientError } = await import("@playa-os/db");

notificationsRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-1111-1111-111111111111";
const OTHER_ORG_ID = "33333333-3333-3333-3333-333333333333";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const AUTH_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };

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
  asAdmin();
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

describe("member scoping (PLA-1195)", () => {
  it("POST /notifications stays org-level: an org key alone is enough", async () => {
    createNotificationMock.mockResolvedValueOnce(ROW);
    const res = await notificationsRouter.request("/notifications", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body: JSON.stringify({ userIds: ROW.userIds, category: "x", title: "t", body: "b" }),
    });
    expect(res.status).toBe(201);
  });

  it.each(["/notifications", `/notifications/${ROW.id}`])(
    "GET %s returns 401 with an org key but no member token",
    async (path) => {
      const res = await notificationsRouter.request(path, { headers: ORG_KEY_ONLY });
      expect(res.status).toBe(401);
      expect(listNotificationsMock).not.toHaveBeenCalled();
      expect(getNotificationByIdMock).not.toHaveBeenCalled();
    },
  );

  it("pins a non-admin member's list to entries addressed to them", async () => {
    listNotificationsMock.mockResolvedValue([]);
    await notificationsRouter.request("/notifications", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(listNotificationsMock).toHaveBeenCalledWith(
      ORG_ID,
      expect.objectContaining({ recipientId: SELF_PROFILE_ID }),
    );
  });

  it("returns 403 when a non-admin member filters by another recipient", async () => {
    const res = await notificationsRouter.request(`/notifications?recipientId=${OTHER_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(listNotificationsMock).not.toHaveBeenCalled();
  });

  it("lets an admin filter by any recipient, or none", async () => {
    listNotificationsMock.mockResolvedValue([]);
    await notificationsRouter.request(`/notifications?recipientId=${OTHER_PROFILE_ID}`, { headers: AUTH_HEADER });
    expect(listNotificationsMock).toHaveBeenLastCalledWith(
      ORG_ID,
      expect.objectContaining({ recipientId: OTHER_PROFILE_ID }),
    );
    await notificationsRouter.request("/notifications", { headers: AUTH_HEADER });
    expect(listNotificationsMock).toHaveBeenLastCalledWith(ORG_ID, expect.objectContaining({ recipientId: undefined }));
  });

  it("returns 404 for an entry a non-admin member is not a recipient of, 200 when they are", async () => {
    getNotificationByIdMock.mockResolvedValueOnce({ ...ROW, userIds: [OTHER_PROFILE_ID] });
    const foreign = await notificationsRouter.request(`/notifications/${ROW.id}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(foreign.status).toBe(404);

    getNotificationByIdMock.mockResolvedValueOnce({ ...ROW, userIds: [OTHER_PROFILE_ID, SELF_PROFILE_ID] });
    const own = await notificationsRouter.request(`/notifications/${ROW.id}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(own.status).toBe(200);
  });
});

const { markNotificationsSeenMock, getNotificationsLastSeenAtMock } = vi.hoisted(() => ({
  markNotificationsSeenMock: vi.fn(),
  getNotificationsLastSeenAtMock: vi.fn(),
}));

vi.mock("@playa-os/portal-data/notifications/inbox", () => ({
  markNotificationsSeen: markNotificationsSeenMock,
  getNotificationsLastSeenAt: getNotificationsLastSeenAtMock,
}));

describe("PUT /notifications/seen (PLA-1261)", () => {
  it("advances and returns the high-water mark", async () => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG_ID,
      keyId: "k",
      scopes: ["members:read", "members:write"],
      plan: "free",
    });
    getNotificationsLastSeenAtMock.mockResolvedValue("2026-09-26T00:00:00.000Z");
    const res = await notificationsRouter.request("/notifications/seen", { method: "PUT", headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.seenAt).toBe("2026-09-26T00:00:00.000Z");
    expect(markNotificationsSeenMock).toHaveBeenCalledWith(expect.objectContaining({ profileId: SELF_PROFILE_ID }));
  });
});

describe("member inbox contract", () => {
  const id = "44444444-4444-4444-8444-444444444444";
  beforeEach(() => {
    getMemberInboxMock.mockReset();
    getMemberInboxMock.mockResolvedValue({ notifications: [], total: 0, unreadCount: 0 });
    markMemberInboxReadMock.mockReset();
    markMemberInboxReadMock.mockResolvedValue(undefined);
  });

  it.each([asMember, asAdmin])(
    "pins reads to the acting recipient regardless of admin privileges",
    async (setActor) => {
      setActor();
      const response = await notificationsRouter.request("/notifications/inbox?limit=20&offset=10", {
        headers: AUTH_HEADER,
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ notifications: [], total: 0, unreadCount: 0 });
      expect(getMemberInboxMock).toHaveBeenCalledWith(ORG_ID, SELF_PROFILE_ID, 20, 10);
    },
  );

  it("ignores a caller-supplied recipient instead of widening access", async () => {
    asAdmin();
    await notificationsRouter.request(`/notifications/inbox?recipientId=${OTHER_PROFILE_ID}`, { headers: AUTH_HEADER });
    expect(getMemberInboxMock).toHaveBeenCalledWith(ORG_ID, SELF_PROFILE_ID, 50, 0);
  });

  it("requires a member token for inbox reads and acknowledgements", async () => {
    expect((await notificationsRouter.request("/notifications/inbox", { headers: ORG_KEY_ONLY })).status).toBe(401);
    expect(
      (
        await notificationsRouter.request("/notifications/inbox/read", {
          method: "PUT",
          headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
          body: JSON.stringify({ notificationIds: [id] }),
        })
      ).status,
    ).toBe(401);
    expect(markMemberInboxReadMock).not.toHaveBeenCalled();
  });

  it.each(["limit=0", "limit=101", "offset=-1", "offset=1.5", "offset=9007199254740991"])(
    "validates pagination %s",
    async (query) => {
      expect(
        (await notificationsRouter.request(`/notifications/inbox?${query}`, { headers: AUTH_HEADER })).status,
      ).toBe(400);
      expect(getMemberInboxMock).not.toHaveBeenCalled();
    },
  );

  it("acknowledges explicit IDs as self without advancing the seen mark", async () => {
    asAdmin();
    const res = await notificationsRouter.request("/notifications/inbox/read", {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ notificationIds: [id] }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(markMemberInboxReadMock).toHaveBeenCalledWith(ORG_ID, SELF_PROFILE_ID, [id]);
  });

  it.each([[], ["bad-id"], Array.from({ length: 101 }, () => id)])(
    "rejects invalid acknowledgement batches",
    async (notificationIds) => {
      const res = await notificationsRouter.request("/notifications/inbox/read", {
        method: "PUT",
        headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
        body: JSON.stringify({ notificationIds }),
      });
      expect(res.status).toBe(400);
      expect(markMemberInboxReadMock).not.toHaveBeenCalled();
    },
  );

  it("rejects forged profile identifiers in acknowledgement bodies", async () => {
    const res = await notificationsRouter.request("/notifications/inbox/read", {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ notificationIds: [id], profileId: OTHER_PROFILE_ID }),
    });
    expect(res.status).toBe(400);
    expect(markMemberInboxReadMock).not.toHaveBeenCalled();
  });

  it("preserves not-found errors for inaccessible messages", async () => {
    const { InboxNotificationNotFoundError } = await import("@playa-os/db");
    markMemberInboxReadMock.mockRejectedValue(new InboxNotificationNotFoundError());
    const res = await notificationsRouter.request("/notifications/inbox/read", {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ notificationIds: [id] }),
    });
    expect(res.status).toBe(404);
  });

  it("requires write scope to acknowledge", async () => {
    validateApiKeyMock.mockResolvedValue({ orgId: ORG_ID, keyId: id, scopes: ["members:read"], plan: "free" });
    const res = await notificationsRouter.request("/notifications/inbox/read", {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ notificationIds: [id] }),
    });
    expect(res.status).toBe(403);
    expect(markMemberInboxReadMock).not.toHaveBeenCalled();
  });
});
