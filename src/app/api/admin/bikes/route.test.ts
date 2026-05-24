import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockQueryBikeInventoryFindMany = vi.fn();
const mockQueryBikeTypesFindMany = vi.fn();
const mockSelectFrom = vi.fn();
const mockInsert = vi.fn();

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
      bikeInventory: { findMany: (...args: unknown[]) => mockQueryBikeInventoryFindMany(...args) },
      bikeTypes: { findMany: (...args: unknown[]) => mockQueryBikeTypesFindMany(...args) },
    },
    select: (...args: unknown[]) => mockSelectFrom(...args),
    insert: (...args: unknown[]) => mockInsert(...args),
  },
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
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
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "member-1", role: "member", orgId: "org-1" } as any,
      error: null,
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(403);
  });

  it("returns fleet status with summary", async () => {
    mockAdminAuth();

    const inventory = [
      {
        id: "inv-1",
        bikeId: "B-101",
        typeId: "type-1",
        status: "available",
        currentRenterId: null,
        notes: null,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
      {
        id: "inv-2",
        bikeId: "B-102",
        typeId: "type-1",
        status: "rented",
        currentRenterId: "user-1",
        notes: null,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
    ];

    const types = [
      {
        id: "type-1",
        name: "Standard",
        description: "Basic cruiser",
        dailyRate: 0,
        depositAmount: 50,
        isActive: true,
      },
    ];

    const rentalsWithMembers = [
      {
        id: "rental-1",
        memberId: "user-1",
        bikeId: "inv-2",
        typeId: "type-1",
        status: "checked_out",
        checkedOutAt: "2026-02-08T10:00:00Z",
        memberName: "Test User",
        memberEmail: "test@example.com",
      },
    ];

    mockQueryBikeInventoryFindMany.mockResolvedValue(inventory);
    mockQueryBikeTypesFindMany.mockResolvedValue(types);

    // Mock the select().from().leftJoin().where() chain for rentals
    const whereMock = vi.fn().mockResolvedValue(rentalsWithMembers);
    const leftJoinMock = vi.fn().mockReturnValue({ where: whereMock });
    const fromMock = vi.fn().mockReturnValue({ leftJoin: leftJoinMock });
    mockSelectFrom.mockReturnValue({ from: fromMock });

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

    const returningMock = vi.fn().mockRejectedValue(new Error("unique constraint violation"));
    const valuesMock = vi.fn().mockReturnValue({ returning: returningMock });
    mockInsert.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ bikeId: "B-101", typeId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(409);
  });

  it("adds bike successfully", async () => {
    mockAdminAuth();

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-bike", bikeId: "B-201" }]);
    const valuesMock = vi.fn().mockReturnValue({ returning: returningMock });
    mockInsert.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ bikeId: "B-201", typeId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.bikeId).toBe("B-201");
  });

  it("returns 401 with 'Unauthorized' when user is null and error is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: null,
    });
    const res = await POST(makePostRequest({ bikeId: "B-201", typeId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 403 if not admin on POST", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "member-1", role: "member", orgId: "org-1" } as any,
      error: null,
    });
    const res = await POST(makePostRequest({ bikeId: "B-201", typeId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(403);
  });

  it("returns 500 when insert throws non-unique error", async () => {
    mockAdminAuth();

    const returningMock = vi.fn().mockRejectedValue(new Error("some other db error"));
    const valuesMock = vi.fn().mockReturnValue({ returning: returningMock });
    mockInsert.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ bikeId: "B-201", typeId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("some other db error");
  });

  it("returns 500 with default message when insert throws non-Error value", async () => {
    mockAdminAuth();

    const returningMock = vi.fn().mockRejectedValue("string error");
    const valuesMock = vi.fn().mockReturnValue({ returning: returningMock });
    mockInsert.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ bikeId: "B-201", typeId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to add bike");
  });

  it("adds bike with notes", async () => {
    mockAdminAuth();

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-bike", bikeId: "B-201" }]);
    const valuesMock = vi.fn().mockReturnValue({ returning: returningMock });
    mockInsert.mockReturnValue({ values: valuesMock });

    const res = await POST(
      makePostRequest({
        bikeId: "B-201",
        typeId: "00000000-0000-4000-8000-000000000001",
        notes: "Flat tire",
      }),
    );
    expect(res.status).toBe(201);
  });
});

// =============================================================================
// Additional GET branch coverage
// =============================================================================

describe("GET /api/admin/bikes — additional branches", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 with 'Unauthorized' when user is null and error is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: null,
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 'Unknown' for bike type not in typeMap", async () => {
    mockAdminAuth();

    const inventory = [
      {
        id: "inv-1",
        bikeId: "B-101",
        typeId: "nonexistent-type",
        status: "available",
        currentRenterId: null,
        notes: null,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
    ];

    mockQueryBikeInventoryFindMany.mockResolvedValue(inventory);
    mockQueryBikeTypesFindMany.mockResolvedValue([]);

    const whereMock = vi.fn().mockResolvedValue([]);
    const leftJoinMock = vi.fn().mockReturnValue({ where: whereMock });
    const fromMock = vi.fn().mockReturnValue({ leftJoin: leftJoinMock });
    mockSelectFrom.mockReturnValue({ from: fromMock });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.fleet[0].typeName).toBe("Unknown");
  });

  it("falls back to 'Unknown' and '' for null member fields in rentals", async () => {
    mockAdminAuth();

    mockQueryBikeInventoryFindMany.mockResolvedValue([]);
    mockQueryBikeTypesFindMany.mockResolvedValue([]);

    const rentalsWithMembers = [
      {
        id: "rental-1",
        memberId: "user-1",
        bikeId: "inv-1",
        typeId: "type-1",
        status: "checked_out",
        checkedOutAt: "2026-02-08T10:00:00Z",
        memberName: null,
        memberEmail: null,
      },
    ];

    const whereMock = vi.fn().mockResolvedValue(rentalsWithMembers);
    const leftJoinMock = vi.fn().mockReturnValue({ where: whereMock });
    const fromMock = vi.fn().mockReturnValue({ leftJoin: leftJoinMock });
    mockSelectFrom.mockReturnValue({ from: fromMock });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.activeRentals[0].memberName).toBe("Unknown");
    expect(body.activeRentals[0].memberEmail).toBe("");
  });

  it("counts maintenance and retired statuses in summary", async () => {
    mockAdminAuth();

    const inventory = [
      {
        id: "inv-1",
        bikeId: "B-101",
        typeId: "type-1",
        status: "maintenance",
        currentRenterId: null,
        notes: "Needs repair",
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
      {
        id: "inv-2",
        bikeId: "B-102",
        typeId: "type-1",
        status: "retired",
        currentRenterId: null,
        notes: null,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
    ];

    const types = [{ id: "type-1", name: "Standard" }];

    mockQueryBikeInventoryFindMany.mockResolvedValue(inventory);
    mockQueryBikeTypesFindMany.mockResolvedValue(types);

    const whereMock = vi.fn().mockResolvedValue([]);
    const leftJoinMock = vi.fn().mockReturnValue({ where: whereMock });
    const fromMock = vi.fn().mockReturnValue({ leftJoin: leftJoinMock });
    mockSelectFrom.mockReturnValue({ from: fromMock });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.summary.maintenance).toBe(1);
    expect(body.summary.retired).toBe(1);
    expect(body.summary.available).toBe(0);
    expect(body.summary.rented).toBe(0);
  });

  it("returns 500 when db throws", async () => {
    mockAdminAuth();
    mockQueryBikeInventoryFindMany.mockRejectedValue(new Error("DB failure"));

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch fleet status");
  });

  it("returns 403 on GET when user.role is undefined", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "member-1", role: undefined, orgId: "org-1" } as any,
      error: null,
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("Admin access required");
  });

  it("returns 403 on POST when user.role is undefined", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "member-1", role: undefined, orgId: "org-1" } as any,
      error: null,
    });

    const res = await POST(makePostRequest({ bikeId: "B-201", typeId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("Admin access required");
  });
});
