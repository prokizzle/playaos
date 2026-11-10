import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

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

const mockGetSupabaseProjectUrl = vi.fn().mockReturnValue("http://localhost:54321");
const mockGetSupabaseEdgeFunctionKey = vi.fn().mockReturnValue("eyJtest.service.key");

vi.mock("@/lib/supabase/env", () => ({
  getSupabaseProjectUrl: () => mockGetSupabaseProjectUrl(),
  getSupabaseEdgeFunctionKey: () => mockGetSupabaseEdgeFunctionKey(),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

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
    user: { id: "admin-1" } as never,
    supabase: { from: mockUserFrom } as never,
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
      user: { id: "member-1" } as never,
      supabase: { from: mockUserFrom } as never,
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
                data: { audience: "all", sent_by: "admin-1" },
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
    const res = await POST(makePostRequest({ title: "Test", body: "Body", role: "all" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 for missing targeting (no userIds or role)", async () => {
    mockAdminAuth();
    const res = await POST(makePostRequest({ title: "Test", body: "Body" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 for missing title", async () => {
    mockAdminAuth();
    const res = await POST(makePostRequest({ body: "Body", role: "all" }));
    expect(res.status).toBe(400);
  });

  it("sends notification to all users via role=all", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      insert: () => ({ error: null }),
    });
    mockFetch.mockResolvedValue({
      json: () => Promise.resolve({ success: true, sent: 42 }),
    });

    const res = await POST(
      makePostRequest({
        title: "Camp Update",
        body: "Playa dust incoming!",
        role: "all",
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.sent).toBe(42);
  });

  it("sends notification to specific users", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      insert: () => ({ error: null }),
    });
    mockFetch.mockResolvedValue({
      json: () => Promise.resolve({ success: true, sent: 2 }),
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
    expect(body.sent).toBe(2);
  });

  it("sends notification by role", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      insert: () => ({ error: null }),
    });
    mockFetch.mockResolvedValue({
      json: () => Promise.resolve({ success: true, sent: 3 }),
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
    expect(body.sent).toBe(3);
  });

  it("returns 502 when edge function reports failure", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      insert: () => ({ error: null }),
    });
    mockFetch.mockResolvedValue({
      json: () => Promise.resolve({ success: false, error: "Expo API error" }),
    });

    const res = await POST(
      makePostRequest({
        title: "Failing Notification",
        body: "This will fail",
        role: "all",
      }),
    );
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe("Expo API error");
  });

  it("returns 500 when supabase config is missing", async () => {
    mockAdminAuth();
    mockGetSupabaseProjectUrl.mockReturnValueOnce(null);

    const res = await POST(
      makePostRequest({
        title: "Test",
        body: "Body",
        role: "all",
      }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("configuration missing");
  });

  it("returns 500 with Error message when fetch throws", async () => {
    mockAdminAuth();
    mockFetch.mockRejectedValueOnce(new Error("Network failure"));

    const res = await POST(
      makePostRequest({
        title: "Test",
        body: "Body",
        role: "all",
      }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Network failure");
  });

  it("returns generic message when fetch throws non-Error", async () => {
    mockAdminAuth();
    mockFetch.mockRejectedValueOnce("plain string error");

    const res = await POST(
      makePostRequest({
        title: "Test",
        body: "Body",
        role: "all",
      }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to send notification");
  });
});

describe("GET /api/admin/notifications — catch block", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 500 when database query throws", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        order: () => ({
          range: () => ({
            data: null,
            error: { message: "DB connection lost" },
            count: null,
          }),
        }),
      }),
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("Failed to fetch notification history");
  });
});

// ---------------------------------------------------------------------------
// Branch coverage tests
// ---------------------------------------------------------------------------

describe("GET /api/admin/notifications — branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // Branch: line 35 `error || "Unauthorized"` right side — user null, error null
  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  // Branch: line 65 `notifications || []` right side — null data with no error
  it("treats null notifications data as empty array", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        order: () => ({
          range: () => ({ data: null, error: null, count: 0 }),
        }),
      }),
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.notifications).toEqual([]);
    expect(body.total).toBe(0);
  });
});

describe("POST /api/admin/notifications — branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // Branch: line 98 `error || "Unauthorized"` right side — user null, error null
  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await POST(makePostRequest({ title: "Test", body: "Body", role: "all" }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  // Branch: line 139 `userIds ?? []` right side — role-only send that fails
  it("uses empty array for user_ids in failure log when userIds is undefined", async () => {
    mockAdminAuth();
    const insertSpy = vi.fn().mockReturnValue({ error: null });
    mockServiceFrom.mockReturnValue({ insert: insertSpy });
    mockFetch.mockResolvedValueOnce({
      json: () => Promise.resolve({ success: false, error: "Push failed" }),
    });

    const res = await POST(makePostRequest({ title: "Fail", body: "Body", role: "member" }));
    expect(res.status).toBe(502);
    // userIds was undefined → ?? [] right branch: user_ids should be []
    expect(insertSpy).toHaveBeenCalledWith(expect.objectContaining({ user_ids: [] }));
  });

  // Branch: line 151 `userIds ?? []` right side — role-only send that succeeds
  it("uses empty array for user_ids in success log when userIds is undefined", async () => {
    mockAdminAuth();
    const insertSpy = vi.fn().mockReturnValue({ error: null });
    mockServiceFrom.mockReturnValue({ insert: insertSpy });
    mockFetch.mockResolvedValueOnce({
      json: () => Promise.resolve({ success: true, sent: 5 }),
    });

    const res = await POST(makePostRequest({ title: "Success", body: "Body", role: "admin" }));
    expect(res.status).toBe(201);
    // userIds was undefined → ?? [] right branch: user_ids should be []
    expect(insertSpy).toHaveBeenCalledWith(expect.objectContaining({ user_ids: [] }));
  });
});

describe("POST /api/admin/notifications — additional branches", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 403 when authenticated user is not admin (line 102 TRUE arm)", async () => {
    mockUserFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: { role: "member" }, error: null }),
        }),
      }),
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" } as never,
      supabase: { from: mockUserFrom } as never,
      error: null,
    });

    const res = await POST(makePostRequest({ title: "Test", body: "Body", role: "all" }));
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({ error: "Admin access required" });
  });

  it("uses fallback strings when edge function returns success:false with no error field (lines 145 and 147 arm 1)", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({ insert: () => ({ error: null }) });
    mockFetch.mockResolvedValue({ json: () => Promise.resolve({ success: false }) });

    const res = await POST(makePostRequest({ title: "Test", body: "Body", role: "all" }));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe("Failed to send notification");
  });
});
