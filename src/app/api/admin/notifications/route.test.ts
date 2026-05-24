import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockQueryNotificationLogFindMany = vi.fn();
const mockSelectFrom = vi.fn();
const mockInsert = vi.fn();
const mockSendOneSignal = vi.fn();

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
}));

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      notificationLog: { findMany: (...args: unknown[]) => mockQueryNotificationLogFindMany(...args) },
    },
    select: (...args: unknown[]) => mockSelectFrom(...args),
    insert: (...args: unknown[]) => mockInsert(...args),
  },
}));

vi.mock("@playa-os/portal-data/notifications/onesignal", () => ({
  sendOneSignalNotification: (...args: unknown[]) => mockSendOneSignal(...args),
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { GET, POST } = await import("./route");

function makeGetRequest(params: Record<string, string> = {}): NextRequest {
  const url = new URL("http://localhost/api/admin/notifications");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return new Request(url.toString(), {
    method: "GET",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function makePostRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/admin/notifications", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function mockAdminAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: "admin-1",
      role: "admin",
      orgId: "org-1",
      email: "admin@example.com",
      name: "Admin User",
      clerkUserId: "clerk-admin-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });
}

// =============================================================================
// GET /api/admin/notifications
// =============================================================================

describe("GET /api/admin/notifications", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns 403 if not admin", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "member-1", role: "member" } as any,
      error: null,
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(403);
  });

  it("returns paginated notification history", async () => {
    mockAdminAuth();
    const notifications = [
      {
        id: "notif-1",
        userIds: [],
        category: "admin_broadcast",
        title: "Test Notification",
        body: "Hello everyone",
        data: { segments: ["All"], sent_by: "admin-1" },
        status: "sent",
        error: null,
        sentAt: "2026-02-08T10:00:00Z",
        createdAt: "2026-02-08T10:00:00Z",
      },
    ];
    mockQueryNotificationLogFindMany.mockResolvedValue(notifications);

    // count query
    const whereMock = vi.fn().mockResolvedValue([{ count: 1 }]);
    const fromMock = vi.fn().mockReturnValue({ where: whereMock });
    mockSelectFrom.mockReturnValue({ from: fromMock });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.notifications).toHaveLength(1);
    expect(body.notifications[0].title).toBe("Test Notification");
    expect(body.notifications[0].sentAt).toBe("2026-02-08T10:00:00Z");
    expect(body.total).toBe(1);
  });

  it("supports status filter", async () => {
    mockAdminAuth();
    mockQueryNotificationLogFindMany.mockResolvedValue([]);

    const whereMock = vi.fn().mockResolvedValue([{ count: 0 }]);
    const fromMock = vi.fn().mockReturnValue({ where: whereMock });
    mockSelectFrom.mockReturnValue({ from: fromMock });

    const res = await GET(makeGetRequest({ status: "failed" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.notifications).toHaveLength(0);
    expect(body.total).toBe(0);
  });

  it("respects custom limit and offset params", async () => {
    mockAdminAuth();
    mockQueryNotificationLogFindMany.mockResolvedValue([]);

    const whereMock = vi.fn().mockResolvedValue([{ count: 50 }]);
    const fromMock = vi.fn().mockReturnValue({ where: whereMock });
    mockSelectFrom.mockReturnValue({ from: fromMock });

    const res = await GET(makeGetRequest({ limit: "10", offset: "20" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.limit).toBe(10);
    expect(body.offset).toBe(20);
    expect(body.total).toBe(50);
  });

  it("caps limit at 100", async () => {
    mockAdminAuth();
    mockQueryNotificationLogFindMany.mockResolvedValue([]);

    const whereMock = vi.fn().mockResolvedValue([{ count: 0 }]);
    const fromMock = vi.fn().mockReturnValue({ where: whereMock });
    mockSelectFrom.mockReturnValue({ from: fromMock });

    const res = await GET(makeGetRequest({ limit: "500" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.limit).toBe(100);
  });

  it("returns 401 when user is null and error is null (GET)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: null });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 500 when GET db query throws", async () => {
    mockAdminAuth();
    mockQueryNotificationLogFindMany.mockRejectedValue(new Error("DB error"));

    const whereMock = vi.fn().mockResolvedValue([{ count: 0 }]);
    const fromMock = vi.fn().mockReturnValue({ where: whereMock });
    mockSelectFrom.mockReturnValue({ from: fromMock });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch notification history");
  });

  it("handles count result with no rows", async () => {
    mockAdminAuth();
    mockQueryNotificationLogFindMany.mockResolvedValue([]);

    const whereMock = vi.fn().mockResolvedValue([]);
    const fromMock = vi.fn().mockReturnValue({ where: whereMock });
    mockSelectFrom.mockReturnValue({ from: fromMock });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(0);
  });
});

// =============================================================================
// POST /api/admin/notifications
// =============================================================================

describe("POST /api/admin/notifications", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await POST(makePostRequest({ title: "Test", body: "Body", segments: ["All"] }));
    expect(res.status).toBe(401);
  });

  it("returns 400 for missing targeting", async () => {
    mockAdminAuth();
    const res = await POST(makePostRequest({ title: "Test", body: "Body" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 for missing title", async () => {
    mockAdminAuth();
    const res = await POST(makePostRequest({ body: "Body", segments: ["All"] }));
    expect(res.status).toBe(400);
  });

  it("sends notification to segments", async () => {
    mockAdminAuth();
    const valuesMock = vi.fn().mockResolvedValue([]);
    mockInsert.mockReturnValue({ values: valuesMock });
    mockSendOneSignal.mockResolvedValue({
      success: true,
      recipients: 42,
      notification_id: "onesignal-123",
    });

    const res = await POST(
      makePostRequest({
        title: "Camp Update",
        body: "Playa dust incoming!",
        segments: ["Subscribed Users"],
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.sent).toBe(true);
    expect(body.recipients).toBe(42);
    expect(body.notificationId).toBe("onesignal-123");
  });

  it("sends notification to specific users", async () => {
    mockAdminAuth();
    const valuesMock = vi.fn().mockResolvedValue([]);
    mockInsert.mockReturnValue({ values: valuesMock });
    mockSendOneSignal.mockResolvedValue({
      success: true,
      recipients: 2,
      notification_id: "onesignal-456",
    });

    const res = await POST(
      makePostRequest({
        title: "Direct Message",
        body: "You have a new task",
        userIds: ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"],
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.sent).toBe(true);
    expect(body.recipients).toBe(2);
  });

  it("sends notification by role", async () => {
    mockAdminAuth();
    const valuesMock = vi.fn().mockResolvedValue([]);
    mockInsert.mockReturnValue({ values: valuesMock });
    mockSendOneSignal.mockResolvedValue({
      success: true,
      recipients: 3,
      notification_id: "onesignal-789",
    });

    const res = await POST(
      makePostRequest({
        title: "Member Announcement",
        body: "Important update for all members",
        role: "member",
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.sent).toBe(true);
    expect(body.recipients).toBe(3);
  });

  it("returns 502 when OneSignal reports failure", async () => {
    mockAdminAuth();
    const valuesMock = vi.fn().mockResolvedValue([]);
    mockInsert.mockReturnValue({ values: valuesMock });
    mockSendOneSignal.mockResolvedValue({
      success: false,
      error: "OneSignal API error",
    });

    const res = await POST(
      makePostRequest({
        title: "Failing Notification",
        body: "This will fail",
        segments: ["All"],
      }),
    );
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe("OneSignal API error");
  });

  it("returns 502 with 'Unknown error' when OneSignal fails without error message", async () => {
    mockAdminAuth();
    const valuesMock = vi.fn().mockResolvedValue([]);
    mockInsert.mockReturnValue({ values: valuesMock });
    mockSendOneSignal.mockResolvedValue({
      success: false,
      error: undefined,
    });

    const res = await POST(
      makePostRequest({
        title: "Failing Notification",
        body: "This will fail",
        segments: ["All"],
      }),
    );
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe("Failed to send notification");
  });

  it("returns 403 when non-admin user tries to POST", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "member-1", role: "member", orgId: "org-1" } as any,
      error: null,
    });

    const res = await POST(
      makePostRequest({
        title: "Test",
        body: "Body",
        segments: ["All"],
      }),
    );
    expect(res.status).toBe(403);
  });

  it("returns 401 when user is null and error is null (POST)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: null });
    const res = await POST(
      makePostRequest({
        title: "Test",
        body: "Body",
        segments: ["All"],
      }),
    );
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 500 with Error message when POST throws Error", async () => {
    mockAdminAuth();
    mockSendOneSignal.mockRejectedValue(new Error("Network failure"));

    const res = await POST(
      makePostRequest({
        title: "Test",
        body: "Body",
        segments: ["All"],
      }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Network failure");
  });

  it("returns 500 with default message when POST throws non-Error", async () => {
    mockAdminAuth();
    mockSendOneSignal.mockRejectedValue("string error");

    const res = await POST(
      makePostRequest({
        title: "Test",
        body: "Body",
        segments: ["All"],
      }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to send notification");
  });

  it("allows super_admin to send notifications", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: {
        id: "super-1",
        role: "super_admin",
        orgId: "org-1",
        email: "super@example.com",
        name: "Super Admin",
        clerkUserId: "clerk-super-1",
        // biome-ignore lint/suspicious/noExplicitAny: test mock
      } as any,
      error: null,
    });

    const valuesMock = vi.fn().mockResolvedValue([]);
    mockInsert.mockReturnValue({ values: valuesMock });
    mockSendOneSignal.mockResolvedValue({
      success: true,
      recipients: 5,
      notification_id: "onesignal-super",
    });

    const res = await POST(
      makePostRequest({
        title: "Super Admin Notification",
        body: "From super admin",
        segments: ["All"],
      }),
    );
    expect(res.status).toBe(201);
  });

  it("returns 403 when role is null/undefined", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1", role: undefined, orgId: "org-1" } as any,
      error: null,
    });

    const res = await POST(
      makePostRequest({
        title: "Test",
        body: "Body",
        segments: ["All"],
      }),
    );
    expect(res.status).toBe(403);
  });
});
