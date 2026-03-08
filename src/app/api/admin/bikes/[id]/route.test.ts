import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockQueryBikeInventoryFindFirst = vi.fn();
const mockUpdate = vi.fn();
const mockDelete = vi.fn();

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
      bikeInventory: { findFirst: (...args: unknown[]) => mockQueryBikeInventoryFindFirst(...args) },
    },
    update: (...args: unknown[]) => mockUpdate(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { PATCH, DELETE } = await import("./route");

const BIKE_ID = "00000000-0000-0000-0000-000000000001";

function makeRequest(method: string, body?: Record<string, unknown>): NextRequest {
  const init: RequestInit = {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
  };
  if (body) init.body = JSON.stringify(body);
  return new Request(`http://localhost/api/admin/bikes/${BIKE_ID}`, init) as unknown as NextRequest;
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

const promiseParams = Promise.resolve({ id: BIKE_ID });

// =============================================================================
// PATCH /api/admin/bikes/:id
// =============================================================================

describe("PATCH /api/admin/bikes/:id", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await PATCH(makeRequest("PATCH", { status: "maintenance" }), { params: promiseParams });
    expect(res.status).toBe(401);
  });

  it("returns 404 if bike not found", async () => {
    mockAdminAuth();
    mockQueryBikeInventoryFindFirst.mockResolvedValue(null);

    const res = await PATCH(makeRequest("PATCH", { status: "maintenance" }), { params: promiseParams });
    expect(res.status).toBe(404);
  });

  it("updates bike status successfully", async () => {
    mockAdminAuth();
    mockQueryBikeInventoryFindFirst.mockResolvedValue({ id: BIKE_ID });

    const whereMock = vi.fn().mockResolvedValue([]);
    const setMock = vi.fn().mockReturnValue({ where: whereMock });
    mockUpdate.mockReturnValue({ set: setMock });

    const res = await PATCH(makeRequest("PATCH", { status: "maintenance" }), { params: promiseParams });
    expect(res.status).toBe(200);
  });
});

// =============================================================================
// DELETE /api/admin/bikes/:id
// =============================================================================

describe("DELETE /api/admin/bikes/:id", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(401);
  });

  it("returns 404 if bike not found", async () => {
    mockAdminAuth();
    mockQueryBikeInventoryFindFirst.mockResolvedValue(null);

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(404);
  });

  it("returns 409 if bike is currently rented", async () => {
    mockAdminAuth();
    mockQueryBikeInventoryFindFirst.mockResolvedValue({ id: BIKE_ID, status: "rented" });

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(409);
  });

  it("deletes bike successfully", async () => {
    mockAdminAuth();
    mockQueryBikeInventoryFindFirst.mockResolvedValue({ id: BIKE_ID, status: "available" });

    const whereMock = vi.fn().mockResolvedValue([]);
    mockDelete.mockReturnValue({ where: whereMock });

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });
});
