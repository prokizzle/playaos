import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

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
            eq: () => ({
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

  it("returns 500 when inventory query fails", async () => {
    mockAdminAuth();
    mockServiceFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            data: null,
            error: { message: "DB connection error" },
          }),
        }),
      }),
    }));

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
  });
});

// Helper: set up GET mock with table-based routing
function setupGetMock({
  inventoryData = [] as unknown[],
  inventoryError = null as unknown,
  typesData = [] as unknown[],
  typesError = null as unknown,
  rentalsData = [] as unknown[],
  rentalsError = null as unknown,
}) {
  mockServiceFrom.mockImplementation((table: string) => {
    if (table === "bike_inventory") {
      return { select: () => ({ eq: () => ({ order: () => ({ data: inventoryData, error: inventoryError }) }) }) };
    }
    if (table === "bike_types") {
      return { select: () => ({ data: typesData, error: typesError }) };
    }
    // bike_rentals
    return { select: () => ({ not: () => ({ eq: () => ({ data: rentalsData, error: rentalsError }) }) }) };
  });
}

describe("GET /api/admin/bikes — additional branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 500 when types query fails", async () => {
    mockAdminAuth();
    setupGetMock({ typesError: { message: "types DB error" } });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
  });

  it("returns 500 when rentals query fails", async () => {
    mockAdminAuth();
    setupGetMock({
      inventoryData: [],
      typesData: [],
      rentalsError: { message: "rentals DB error" },
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
  });

  it("uses 'Unknown' for typeName when bike type not in typeMap", async () => {
    mockAdminAuth();
    setupGetMock({
      inventoryData: [
        {
          id: "b1",
          bike_id: "B-X",
          type_id: "no-match",
          status: "available",
          current_renter_id: null,
          notes: null,
          created_at: "2026-01-01",
          updated_at: "2026-01-01",
        },
      ],
      typesData: [
        { id: "type-1", name: "Standard", description: "", daily_rate: 0, deposit_amount: 0, is_active: true },
      ],
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.fleet[0].typeName).toBe("Unknown");
  });

  it("uses 'Unknown' memberName and empty memberEmail when member is null", async () => {
    mockAdminAuth();
    setupGetMock({
      rentalsData: [
        {
          id: "r1",
          member_id: "u1",
          bike_id: "b1",
          type_id: "t1",
          status: "checked_out",
          checked_out_at: "2026-01-01",
          member: null,
        },
      ],
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.activeRentals[0].memberName).toBe("Unknown");
    expect(body.activeRentals[0].memberEmail).toBe("");
  });

  it("counts maintenance and retired statuses in summary", async () => {
    mockAdminAuth();
    setupGetMock({
      inventoryData: [
        {
          id: "b1",
          bike_id: "B-M",
          type_id: "t1",
          status: "maintenance",
          current_renter_id: null,
          notes: null,
          created_at: "2026-01-01",
          updated_at: "2026-01-01",
        },
        {
          id: "b2",
          bike_id: "B-R",
          type_id: "t1",
          status: "retired",
          current_renter_id: null,
          notes: null,
          created_at: "2026-01-01",
          updated_at: "2026-01-01",
        },
      ],
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.summary.maintenance).toBe(1);
    expect(body.summary.retired).toBe(1);
  });

  it("handles null inventory/types/rentals data gracefully", async () => {
    mockAdminAuth();
    setupGetMock({ inventoryData: null as never, typesData: null as never, rentalsData: null as never });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.fleet).toEqual([]);
    expect(body.activeRentals).toEqual([]);
    expect(body.bikeTypes).toEqual([]);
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
    const res = await POST(makePostRequest({ bikeId: "B-201", typeId: "00000000-0000-4000-8000-000000000001" }));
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

    const res = await POST(makePostRequest({ bikeId: "B-101", typeId: "00000000-0000-4000-8000-000000000001" }));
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

    const res = await POST(makePostRequest({ bikeId: "B-201", typeId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.bikeId).toBe("B-201");
  });

  it("returns 403 if not admin", async () => {
    mockUserFrom.mockReturnValue({
      select: () => ({ eq: () => ({ single: () => ({ data: { role: "member" }, error: null }) }) }),
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "member-1" } as never,
      supabase: { from: mockUserFrom } as never,
      error: null,
    });
    const res = await POST(makePostRequest({ bikeId: "B-999", typeId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(403);
  });

  it("returns 500 when insert fails with non-unique error", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      insert: () => ({
        select: () => ({
          single: () => ({ data: null, error: { code: "23000", message: "FK violation" } }),
        }),
      }),
    });
    const res = await POST(makePostRequest({ bikeId: "B-999", typeId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
  });

  it("returns 500 with 'Failed to add bike' when bike is null and no error", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      insert: () => ({ select: () => ({ single: () => ({ data: null, error: null }) }) }),
    });
    const res = await POST(makePostRequest({ bikeId: "B-999", typeId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("Failed to add bike");
  });

  it("includes notes in insert when provided", async () => {
    mockAdminAuth();
    let insertArgs: unknown;
    mockServiceFrom.mockReturnValue({
      insert: (args: unknown) => {
        insertArgs = args;
        return { select: () => ({ single: () => ({ data: { id: "b1", bike_id: "B-301" }, error: null }) }) };
      },
    });
    await POST(
      makePostRequest({
        bikeId: "B-301",
        typeId: "00000000-0000-4000-8000-000000000001",
        notes: "Handle bar scratched",
      }),
    );
    expect((insertArgs as { notes: string }).notes).toBe("Handle bar scratched");
  });
});

// ---------------------------------------------------------------------------
// Branch coverage tests
// ---------------------------------------------------------------------------

describe("GET /api/admin/bikes — branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // Branch: line 22 `error || "Unauthorized"` right side
  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  // Branch: line 44 `if (inventoryRes.error)` true branch
  it("returns 500 when inventory query fails (line 44 if branch)", async () => {
    mockAdminAuth();
    setupGetMock({ inventoryError: { message: "inventory DB error" } });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch fleet status");
  });
});

describe("POST /api/admin/bikes — branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // Branch: line 109 `error || "Unauthorized"` right side
  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await POST(makePostRequest({ bikeId: "B-1", typeId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  // Branch: line 142 `err instanceof Error ? ... : "Failed to add bike"` false side
  it("returns 'Failed to add bike' when thrown error is not an Error instance", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      insert: () => {
        // biome-ignore lint/suspicious/noExplicitAny: test — throw non-Error to hit false branch
        throw "plain string error" as any;
      },
    });
    const res = await POST(makePostRequest({ bikeId: "B-1", typeId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to add bike");
  });
});
