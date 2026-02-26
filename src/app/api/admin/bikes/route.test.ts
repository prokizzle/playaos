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

function makeGetRequest(): NextRequest {
  return new Request("http://localhost/api/admin/bikes", {
    method: "GET",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function makePostRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/admin/bikes", {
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
// GET /api/admin/bikes
// =============================================================================

describe("GET /api/admin/bikes", () => {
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

  it("returns fleet status with summary", async () => {
    mockAdminAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // bike_inventory
        return {
          select: () => ({
            order: () => ({
              data: [
                {
                  id: "inv-1",
                  bike_id: "B-101",
                  type_id: "type-1",
                  status: "available",
                  current_renter_id: null,
                  notes: null,
                  created_at: "2026-01-01",
                  updated_at: "2026-01-01",
                },
                {
                  id: "inv-2",
                  bike_id: "B-102",
                  type_id: "type-1",
                  status: "rented",
                  current_renter_id: "user-1",
                  notes: null,
                  created_at: "2026-01-01",
                  updated_at: "2026-01-01",
                },
              ],
              error: null,
            }),
          }),
        };
      }
      if (callCount === 2) {
        // bike_types
        return {
          select: () => ({
            data: [
              {
                id: "type-1",
                name: "Standard",
                description: "Basic cruiser",
                daily_rate: 0,
                deposit_amount: 50,
                is_active: true,
              },
            ],
            error: null,
          }),
        };
      }
      // bike_rentals
      return {
        select: () => ({
          not: () => ({
            eq: () => ({
              data: [
                {
                  id: "rental-1",
                  member_id: "user-1",
                  bike_id: "inv-2",
                  type_id: "type-1",
                  status: "checked_out",
                  checked_out_at: "2026-02-08T10:00:00Z",
                  member: { id: "user-1", name: "Test User", email: "test@example.com" },
                },
              ],
              error: null,
            }),
          }),
        }),
      };
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.fleet).toHaveLength(2);
    expect(body.activeRentals).toHaveLength(1);
    expect(body.summary.total).toBe(2);
    expect(body.summary.available).toBe(1);
    expect(body.summary.rented).toBe(1);
  });
});

// =============================================================================
// POST /api/admin/bikes
// =============================================================================

describe("POST /api/admin/bikes", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await POST(makePostRequest({ bikeId: "B-201", typeId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 for invalid body", async () => {
    mockAdminAuth();
    const res = await POST(makePostRequest({}));
    expect(res.status).toBe(400);
  });

  it("returns 409 for duplicate bike ID", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      insert: () => ({
        select: () => ({
          single: () => ({
            data: null,
            error: { code: "23505", message: "duplicate key" },
          }),
        }),
      }),
    });

    const res = await POST(makePostRequest({ bikeId: "B-101", typeId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(409);
  });

  it("adds bike successfully", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      insert: () => ({
        select: () => ({
          single: () => ({
            data: { id: "new-bike", bike_id: "B-201" },
            error: null,
          }),
        }),
      }),
    });

    const res = await POST(makePostRequest({ bikeId: "B-201", typeId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.bikeId).toBe("B-201");
  });
});
