import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockQueryBikeInventoryFindMany = vi.fn();
const mockQueryBikeTypesFindMany = vi.fn();
const mockSelectFrom = vi.fn();
const mockInsert = vi.fn();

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

    const returningMock = vi.fn().mockRejectedValue(new Error("unique constraint violation"));
    const valuesMock = vi.fn().mockReturnValue({ returning: returningMock });
    mockInsert.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ bikeId: "B-101", typeId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(409);
  });

  it("adds bike successfully", async () => {
    mockAdminAuth();

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-bike", bikeId: "B-201" }]);
    const valuesMock = vi.fn().mockReturnValue({ returning: returningMock });
    mockInsert.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ bikeId: "B-201", typeId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.bikeId).toBe("B-201");
  });
});
