import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockServiceFrom = vi.fn();
const mockUserFrom = vi.fn();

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

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { GET, POST } = await import("./route");

function makeGetRequest(params: Record<string, string> = {}): NextRequest {
  const url = new URL("http://localhost/api/admin/checkin");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return new Request(url.toString(), {
    method: "GET",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function makePostRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/admin/checkin", {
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
    supabase: { from: mockUserFrom } as unknown as ReturnType<typeof getAuthenticatedUser> extends Promise<infer R>
      ? R extends { supabase: infer S }
        ? S
        : never
      : never,
    error: null,
  });
}

function mockMemberAuth() {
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
}

// =============================================================================
// GET /api/admin/checkin
// =============================================================================

describe("GET /api/admin/checkin", () => {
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
    mockMemberAuth();
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(403);
  });

  it("returns active presence list", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        is: () => ({
          order: () => ({
            data: [
              {
                id: "checkin-1",
                user_id: "user-1",
                type: "general",
                checked_in_at: "2026-02-08T10:00:00Z",
                notes: null,
                profile: { id: "user-1", name: "Test User", email: "test@example.com" },
              },
            ],
            error: null,
          }),
        }),
      }),
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.presence).toHaveLength(1);
    expect(body.presence[0].name).toBe("Test User");
    expect(body.presence[0].checkinId).toBe("checkin-1");
  });

  it("returns history when requested", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        order: () => ({
          limit: () => ({
            data: [
              {
                id: "checkin-1",
                user_id: "user-1",
                type: "general",
                checked_in_at: "2026-02-08T10:00:00Z",
                checked_out_at: "2026-02-08T18:00:00Z",
                notes: "Gate duty",
                profile: { id: "user-1", name: "Test User", email: "test@example.com" },
              },
            ],
            error: null,
          }),
        }),
      }),
    });

    const res = await GET(makeGetRequest({ history: "true" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.history).toHaveLength(1);
    expect(body.history[0].checkedOutAt).toBe("2026-02-08T18:00:00Z");
  });
});

// =============================================================================
// POST /api/admin/checkin
// =============================================================================

describe("POST /api/admin/checkin", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await POST(makePostRequest({ userId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(401);
  });

  it("returns 403 if not admin", async () => {
    mockMemberAuth();
    const res = await POST(makePostRequest({ userId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(403);
  });

  it("returns 400 for invalid body", async () => {
    mockAdminAuth();
    const res = await POST(makePostRequest({}));
    expect(res.status).toBe(400);
  });

  it("returns 409 if member already checked in", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          is: () => ({
            limit: () => ({ data: [{ id: "existing-checkin" }], error: null }),
          }),
        }),
      }),
    });

    const res = await POST(
      makePostRequest({
        userId: "00000000-0000-0000-0000-000000000001",
        type: "general",
      }),
    );
    expect(res.status).toBe(409);
  });

  it("checks in member successfully", async () => {
    mockAdminAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // Check existing
        return {
          select: () => ({
            eq: () => ({
              is: () => ({
                limit: () => ({ data: [], error: null }),
              }),
            }),
          }),
        };
      }
      // Insert
      return {
        insert: () => ({
          select: () => ({
            single: () => ({
              data: { id: "new-checkin", checked_in_at: "2026-02-08T10:00:00Z" },
              error: null,
            }),
          }),
        }),
      };
    });

    const res = await POST(
      makePostRequest({
        userId: "00000000-0000-0000-0000-000000000001",
        type: "placement",
        notes: "Early arrival",
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.checkinId).toBe("new-checkin");
  });
});
