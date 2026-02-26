import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockServiceFrom = vi.fn();
const mockUserFrom = vi.fn();
const mockFetch = vi.fn();

vi.mock("@/lib/api/auth", () => ({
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

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ from: mockServiceFrom }),
}));

// Mock environment variables (Vercel Supabase integration names)
vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-anon-key");

// Mock global fetch for edge function calls
vi.stubGlobal("fetch", mockFetch);

const { getAuthenticatedUser } = await import("@/lib/api/auth");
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
  mockUserFrom.mockReturnValue({
    select: () => ({
      eq: () => ({
        single: () => ({ data: { role: "admin" }, error: null }),
      }),
    }),
  });

  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "admin-1" } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: { from: mockUserFrom } as any,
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
    mockUserFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: { role: "member" }, error: null }),
        }),
      }),
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "member-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockUserFrom } as any,
      error: null,
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(403);
  });

  it("returns paginated notification history", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        order: () => ({
          range: () => ({
            data: [
              {
                id: "notif-1",
                user_ids: [],
                category: "admin_broadcast",
                title: "Test Notification",
                body: "Hello everyone",
                data: { segments: ["All"], sent_by: "admin-1" },
                status: "sent",
                error: null,
                sent_at: "2026-02-08T10:00:00Z",
                created_at: "2026-02-08T10:00:00Z",
              },
            ],
            error: null,
            count: 1,
          }),
        }),
      }),
    });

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
    mockServiceFrom.mockReturnValue({
      select: () => ({
        order: () => ({
          eq: () => ({
            range: () => ({
              data: [],
              error: null,
              count: 0,
            }),
          }),
        }),
      }),
    });

    const res = await GET(makeGetRequest({ status: "failed" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.notifications).toHaveLength(0);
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
    mockServiceFrom.mockReturnValue({
      insert: () => ({ error: null }),
    });
    mockFetch.mockResolvedValue({
      json: () => Promise.resolve({ success: true, recipients: 42, notification_id: "onesignal-123" }),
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
    mockServiceFrom.mockReturnValue({
      insert: () => ({ error: null }),
    });
    mockFetch.mockResolvedValue({
      json: () => Promise.resolve({ success: true, recipients: 2, notification_id: "onesignal-456" }),
    });

    const res = await POST(
      makePostRequest({
        title: "Direct Message",
        body: "You have a new task",
        userIds: ["00000000-0000-0000-0000-000000000001", "00000000-0000-0000-0000-000000000002"],
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.sent).toBe(true);
    expect(body.recipients).toBe(2);
  });

  it("sends notification by role", async () => {
    mockAdminAuth();
    // First call: mockServiceFrom for role lookup (profiles.select.eq)
    // Second call: mockServiceFrom for notification_log insert
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // profiles query for role resolution
        return {
          select: () => ({
            eq: () => ({
              data: [{ id: "user-a" }, { id: "user-b" }, { id: "user-c" }],
              error: null,
            }),
          }),
        };
      }
      // notification_log insert
      return { insert: () => ({ error: null }) };
    });

    mockFetch.mockResolvedValue({
      json: () => Promise.resolve({ success: true, recipients: 3, notification_id: "onesignal-789" }),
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

  it("returns 502 when edge function reports failure", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      insert: () => ({ error: null }),
    });
    mockFetch.mockResolvedValue({
      json: () => Promise.resolve({ success: false, error: "OneSignal API error" }),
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
});
