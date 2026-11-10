import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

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

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

const mockHasProfileRole = vi.fn();
vi.mock("@/lib/queries", () => ({
  hasProfileRole: (...args: unknown[]) => mockHasProfileRole(...args),
  ADMIN_LEVEL_ROLES: ["admin", "super_admin"],
}));

const mockQueryResult = vi.fn();
// Build a deeply chainable mock that terminates at range()
function makeQueryChain(): Record<string, unknown> {
  const chain: Record<string, unknown> = {};
  const methods = ["select", "in", "eq", "or", "order", "not", "filter", "ilike"];
  for (const m of methods) {
    chain[m] = () => makeQueryChain();
  }
  chain.range = () => mockQueryResult();
  return chain;
}

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: () => makeQueryChain(),
  })),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { GET } = await import("./route");

const mockRow = {
  id: "user-1",
  first_name: "Jane",
  last_name: "Doe",
  email: "jane@example.com",
  phone: "555-1234",
  birthday: "1990-01-01",
  status: "active",
  google_contact_sync: [
    {
      admin_user_id: "admin-1",
      sync_status: "synced",
      synced_at: "2024-01-15T00:00:00Z",
      google_resource_name: "people/123",
      error_message: null,
    },
  ],
};

function makeRequest(params: Record<string, string> = {}): NextRequest {
  const url = new URL("http://localhost/api/admin/contacts");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return new Request(url.toString(), {
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function mockAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: { id: "admin-1" } as never,
    supabase: {} as never,
    error: null,
  });
}

describe("GET /api/admin/contacts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHasProfileRole.mockResolvedValue(true);
    mockQueryResult.mockResolvedValue({ data: [mockRow], error: null, count: 1 });
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Missing authorization header" });
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns 403 when user is not admin", async () => {
    mockAuth();
    mockHasProfileRole.mockResolvedValue(false);
    const res = await GET(makeRequest());
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({ error: "Admin access required" });
  });

  it("returns contacts on success with correct shape", async () => {
    mockAuth();
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(1);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].profileId).toBe("user-1");
    expect(body.data[0].firstName).toBe("Jane");
    expect(body.data[0].syncStatus).toBe("synced");
    expect(body.data[0].syncedAt).toBe("2024-01-15T00:00:00Z");
    expect(body.data[0].googleResourceName).toBe("people/123");
  });

  it("returns null sync fields when no matching sync row for admin", async () => {
    mockAuth();
    mockQueryResult.mockResolvedValue({
      data: [{ ...mockRow, google_contact_sync: [{ admin_user_id: "other-admin", sync_status: "synced" }] }],
      error: null,
      count: 1,
    });
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.data[0].syncStatus).toBeNull();
    expect(body.data[0].syncedAt).toBeNull();
  });

  it("treats non-array google_contact_sync as empty (line 106 branch)", async () => {
    mockAuth();
    mockQueryResult.mockResolvedValue({
      data: [{ ...mockRow, google_contact_sync: null }],
      error: null,
      count: 1,
    });
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.data[0].syncStatus).toBeNull();
  });

  it("applies syncStatus='synced' filter to data post-fetch", async () => {
    mockAuth();
    mockQueryResult.mockResolvedValue({
      data: [
        mockRow, // synced
        { ...mockRow, id: "user-2", google_contact_sync: [] }, // not synced → null syncStatus
      ],
      error: null,
      count: 2,
    });
    const res = await GET(makeRequest({ syncStatus: "synced" }));
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].syncStatus).toBe("synced");
  });

  it("applies syncStatus='not_synced' filter to include null and deleted", async () => {
    mockAuth();
    mockQueryResult.mockResolvedValue({
      data: [
        mockRow, // synced — should be excluded
        { ...mockRow, id: "user-2", google_contact_sync: [] }, // null syncStatus — should be included
      ],
      error: null,
      count: 2,
    });
    const res = await GET(makeRequest({ syncStatus: "not_synced" }));
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].profileId).toBe("user-2");
  });

  it("does not filter when syncStatus is invalid", async () => {
    mockAuth();
    mockQueryResult.mockResolvedValue({ data: [mockRow], error: null, count: 1 });
    const res = await GET(makeRequest({ syncStatus: "unknown_status" }));
    const body = await res.json();
    expect(body.data).toHaveLength(1);
  });

  it("sorts by sync_status post-fetch when sortBy=sync_status", async () => {
    mockAuth();
    const rowA = {
      ...mockRow,
      id: "user-a",
      google_contact_sync: [{ ...mockRow.google_contact_sync[0], sync_status: "failed" }],
    };
    const rowB = { ...mockRow, id: "user-b" }; // synced
    mockQueryResult.mockResolvedValue({ data: [rowB, rowA], error: null, count: 2 });
    const res = await GET(makeRequest({ sortBy: "sync_status", sortOrder: "asc" }));
    const body = await res.json();
    // "failed" < "synced" alphabetically
    expect(body.data[0].profileId).toBe("user-a");
  });

  it("sorts by synced_at post-fetch when sortBy=synced_at", async () => {
    mockAuth();
    const rowA = {
      ...mockRow,
      id: "user-a",
      google_contact_sync: [{ ...mockRow.google_contact_sync[0], synced_at: "2024-01-01T00:00:00Z" }],
    };
    const rowB = {
      ...mockRow,
      id: "user-b",
      google_contact_sync: [{ ...mockRow.google_contact_sync[0], synced_at: "2024-06-01T00:00:00Z" }],
    };
    mockQueryResult.mockResolvedValue({ data: [rowB, rowA], error: null, count: 2 });
    const res = await GET(makeRequest({ sortBy: "synced_at", sortOrder: "asc" }));
    const body = await res.json();
    expect(body.data[0].profileId).toBe("user-a");
  });

  it("sorts descending when sortOrder=desc", async () => {
    mockAuth();
    const rowA = {
      ...mockRow,
      id: "user-a",
      google_contact_sync: [{ ...mockRow.google_contact_sync[0], sync_status: "failed" }],
    };
    const rowB = { ...mockRow, id: "user-b" }; // synced
    mockQueryResult.mockResolvedValue({ data: [rowA, rowB], error: null, count: 2 });
    const res = await GET(makeRequest({ sortBy: "sync_status", sortOrder: "desc" }));
    const body = await res.json();
    // "synced" > "failed" so user-b first in desc
    expect(body.data[0].profileId).toBe("user-b");
  });

  it("uses default sortBy=first_name when invalid column provided", async () => {
    mockAuth();
    // Should not throw — uses profile sort path
    const res = await GET(makeRequest({ sortBy: "invalid_col" }));
    expect(res.status).toBe(200);
  });

  it("returns 500 when queryError is set", async () => {
    mockAuth();
    mockQueryResult.mockResolvedValue({ data: null, error: { message: "db error" }, count: null });
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to fetch contacts" });
  });

  it("returns 500 when unexpected error thrown (catch block)", async () => {
    mockAuth();
    mockHasProfileRole.mockRejectedValueOnce(new Error("DB down"));
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
  });

  it("returns total=0 when count is null", async () => {
    mockAuth();
    mockQueryResult.mockResolvedValue({ data: [], error: null, count: null });
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.total).toBe(0);
  });

  it("applies valid profileStatus filter (line 76 true branch)", async () => {
    mockAuth();
    mockQueryResult.mockResolvedValue({ data: [mockRow], error: null, count: 1 });
    const res = await GET(makeRequest({ profileStatus: "active" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(1);
  });

  it("applies searchQuery filter (lines 83-84 true branch)", async () => {
    mockAuth();
    mockQueryResult.mockResolvedValue({ data: [mockRow], error: null, count: 1 });
    const res = await GET(makeRequest({ q: "jane" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].firstName).toBe("Jane");
  });

  it("uses NaN fallback of 20 for limit and 0 for offset when params are non-numeric (lines 37-38)", async () => {
    mockAuth();
    mockQueryResult.mockResolvedValue({ data: [mockRow], error: null, count: 1 });
    const res = await GET(makeRequest({ limit: "abc", offset: "xyz" }));
    expect(res.status).toBe(200);
  });

  it("includes 'deleted' syncStatus in not_synced filter (line 127 || right arm)", async () => {
    mockAuth();
    mockQueryResult.mockResolvedValue({
      data: [
        {
          ...mockRow,
          id: "user-deleted",
          google_contact_sync: [
            {
              admin_user_id: "admin-1",
              sync_status: "deleted",
              synced_at: null,
              google_resource_name: null,
              error_message: null,
            },
          ],
        },
        mockRow, // synced — should be excluded
      ],
      error: null,
      count: 2,
    });
    const res = await GET(makeRequest({ syncStatus: "not_synced" }));
    const body = await res.json();
    expect(body.data.some((r: { profileId: string }) => r.profileId === "user-deleted")).toBe(true);
    expect(body.data.some((r: { profileId: string }) => r.profileId === "user-1")).toBe(false);
  });

  it("covers ?? '' fallback when syncStatus is null during post-fetch sort (line 136)", async () => {
    mockAuth();
    const rowNoSync = { ...mockRow, id: "user-nosync", google_contact_sync: [] }; // null syncStatus
    mockQueryResult.mockResolvedValue({ data: [rowNoSync, mockRow], error: null, count: 2 });
    const res = await GET(makeRequest({ sortBy: "sync_status", sortOrder: "asc" }));
    expect(res.status).toBe(200);
    // null → "" which sorts before "synced", so user-nosync first
    const body = await res.json();
    expect(body.data[0].profileId).toBe("user-nosync");
  });

  it("covers equal comparison returning 0 when sort values are equal (line 138 == case)", async () => {
    mockAuth();
    const rowA = { ...mockRow, id: "user-a" }; // both have same syncedAt
    const rowB = { ...mockRow, id: "user-b" };
    mockQueryResult.mockResolvedValue({ data: [rowA, rowB], error: null, count: 2 });
    // Both rows have same sync_status "synced", so cmp=0
    const res = await GET(makeRequest({ sortBy: "sync_status", sortOrder: "asc" }));
    expect(res.status).toBe(200);
  });

  it("returns empty data when rows is null and error is null (line 105 ?? [] right arm)", async () => {
    mockAuth();
    mockQueryResult.mockResolvedValue({ data: null, error: null, count: 0 });
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(0);
    expect(body.total).toBe(0);
  });

  it("covers b.syncStatus ?? '' fallback when b has null syncStatus in sort (line 136 branch 29 arm 1)", async () => {
    mockAuth();
    const rowNoSync = { ...mockRow, id: "user-nosync", google_contact_sync: [] }; // null syncStatus
    // Place synced row first so b=rowNoSync in comparator, hitting b.syncStatus ?? ""
    mockQueryResult.mockResolvedValue({ data: [mockRow, rowNoSync], error: null, count: 2 });
    const res = await GET(makeRequest({ sortBy: "sync_status", sortOrder: "asc" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    // "" < "synced", so rowNoSync should sort first
    expect(body.data[0].profileId).toBe("user-nosync");
  });

  it("covers a.syncedAt ?? '' fallback when a has null syncedAt in sort (line 137 branch 32 arm 1)", async () => {
    mockAuth();
    const rowNoSyncedAt = {
      ...mockRow,
      id: "user-nosyncedat",
      google_contact_sync: [
        {
          admin_user_id: "admin-1",
          sync_status: "synced",
          synced_at: null,
          google_resource_name: null,
          error_message: null,
        },
      ],
    };
    mockQueryResult.mockResolvedValue({ data: [rowNoSyncedAt, mockRow], error: null, count: 2 });
    const res = await GET(makeRequest({ sortBy: "synced_at", sortOrder: "asc" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    // null → "" sorts before "2024-01-15T00:00:00Z"
    expect(body.data[0].profileId).toBe("user-nosyncedat");
  });
});
