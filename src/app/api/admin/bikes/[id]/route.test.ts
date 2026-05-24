import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockQueryBikeInventoryFindFirst = vi.fn();
const mockUpdate = vi.fn();
const mockDelete = vi.fn();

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

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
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

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { PATCH, DELETE } = await import("./route");

const BIKE_ID = "00000000-0000-4000-8000-000000000001";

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

function mockSuperAdminAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: "sa-1",
      role: "super_admin",
      orgId: "org-1",
      email: "sa@example.com",
      name: "Super Admin",
      clerkUserId: "clerk-sa-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });
}

function mockMemberAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: "member-1",
      role: "member",
      orgId: "org-1",
      email: "member@example.com",
      name: "Member User",
      clerkUserId: "clerk-member-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });
}

function setupUpdateMock() {
  const whereMock = vi.fn().mockResolvedValue([]);
  const setMock = vi.fn().mockReturnValue({ where: whereMock });
  mockUpdate.mockReturnValue({ set: setMock });
  return { setMock, whereMock };
}

function setupDeleteMock() {
  const whereMock = vi.fn().mockResolvedValue([]);
  mockDelete.mockReturnValue({ where: whereMock });
  return { whereMock };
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

  it("returns 401 with default message when error is falsy but user is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: null,
    });
    const res = await PATCH(makeRequest("PATCH", { status: "maintenance" }), { params: promiseParams });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 403 for non-admin role", async () => {
    mockMemberAuth();
    const res = await PATCH(makeRequest("PATCH", { status: "maintenance" }), { params: promiseParams });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("Admin access required");
  });

  it("returns 403 when user role is null/undefined", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: {
        id: "u-1",
        role: null,
        orgId: "org-1",
        email: "test@example.com",
        // biome-ignore lint/suspicious/noExplicitAny: test mock
      } as any,
      error: null,
    });
    const res = await PATCH(makeRequest("PATCH", { status: "maintenance" }), { params: promiseParams });
    expect(res.status).toBe(403);
  });

  it("returns 400 for invalid body (bad status value)", async () => {
    mockAdminAuth();
    const res = await PATCH(makeRequest("PATCH", { status: "flying" }), { params: promiseParams });
    expect(res.status).toBe(400);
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
    setupUpdateMock();

    const res = await PATCH(makeRequest("PATCH", { status: "maintenance" }), { params: promiseParams });
    expect(res.status).toBe(200);
  });

  it("clears currentRenterId when setting status to available", async () => {
    mockAdminAuth();
    mockQueryBikeInventoryFindFirst.mockResolvedValue({ id: BIKE_ID });
    const { setMock } = setupUpdateMock();

    const res = await PATCH(makeRequest("PATCH", { status: "available" }), { params: promiseParams });
    expect(res.status).toBe(200);
    // Verify that the set call included currentRenterId: null
    const setArg = setMock.mock.calls[0][0];
    expect(setArg.currentRenterId).toBeNull();
    expect(setArg.status).toBe("available");
  });

  it("does not clear currentRenterId for non-available status", async () => {
    mockAdminAuth();
    mockQueryBikeInventoryFindFirst.mockResolvedValue({ id: BIKE_ID });
    const { setMock } = setupUpdateMock();

    const res = await PATCH(makeRequest("PATCH", { status: "retired" }), { params: promiseParams });
    expect(res.status).toBe(200);
    const setArg = setMock.mock.calls[0][0];
    expect(setArg.currentRenterId).toBeUndefined();
  });

  it("updates notes field", async () => {
    mockAdminAuth();
    mockQueryBikeInventoryFindFirst.mockResolvedValue({ id: BIKE_ID });
    const { setMock } = setupUpdateMock();

    const res = await PATCH(makeRequest("PATCH", { notes: "Flat tire" }), { params: promiseParams });
    expect(res.status).toBe(200);
    const setArg = setMock.mock.calls[0][0];
    expect(setArg.notes).toBe("Flat tire");
  });

  it("allows setting notes to null", async () => {
    mockAdminAuth();
    mockQueryBikeInventoryFindFirst.mockResolvedValue({ id: BIKE_ID });
    const { setMock } = setupUpdateMock();

    const res = await PATCH(makeRequest("PATCH", { notes: null }), { params: promiseParams });
    expect(res.status).toBe(200);
    const setArg = setMock.mock.calls[0][0];
    expect(setArg.notes).toBeNull();
  });

  it("works with super_admin role", async () => {
    mockSuperAdminAuth();
    mockQueryBikeInventoryFindFirst.mockResolvedValue({ id: BIKE_ID });
    setupUpdateMock();

    const res = await PATCH(makeRequest("PATCH", { status: "maintenance" }), { params: promiseParams });
    expect(res.status).toBe(200);
  });

  it("returns 500 with Error message on unexpected error", async () => {
    mockAdminAuth();
    mockQueryBikeInventoryFindFirst.mockRejectedValue(new Error("DB connection lost"));

    const res = await PATCH(makeRequest("PATCH", { status: "maintenance" }), { params: promiseParams });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB connection lost");
  });

  it("returns 500 with default message on non-Error throw", async () => {
    mockAdminAuth();
    mockQueryBikeInventoryFindFirst.mockRejectedValue("string error");

    const res = await PATCH(makeRequest("PATCH", { status: "maintenance" }), { params: promiseParams });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to update bike");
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

  it("returns 401 with default message when error is falsy but user is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: null,
    });
    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 403 for non-admin role", async () => {
    mockMemberAuth();
    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("Admin access required");
  });

  it("returns 403 when user role is null/undefined", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: {
        id: "u-1",
        role: null,
        orgId: "org-1",
        email: "test@example.com",
        // biome-ignore lint/suspicious/noExplicitAny: test mock
      } as any,
      error: null,
    });
    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(403);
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
    setupDeleteMock();

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  it("deletes bike in maintenance status", async () => {
    mockAdminAuth();
    mockQueryBikeInventoryFindFirst.mockResolvedValue({ id: BIKE_ID, status: "maintenance" });
    setupDeleteMock();

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(200);
  });

  it("deletes bike in retired status", async () => {
    mockAdminAuth();
    mockQueryBikeInventoryFindFirst.mockResolvedValue({ id: BIKE_ID, status: "retired" });
    setupDeleteMock();

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(200);
  });

  it("works with super_admin role", async () => {
    mockSuperAdminAuth();
    mockQueryBikeInventoryFindFirst.mockResolvedValue({ id: BIKE_ID, status: "available" });
    setupDeleteMock();

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(200);
  });

  it("returns 500 with Error message on unexpected error", async () => {
    mockAdminAuth();
    mockQueryBikeInventoryFindFirst.mockRejectedValue(new Error("DB timeout"));

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB timeout");
  });

  it("returns 500 with default message on non-Error throw", async () => {
    mockAdminAuth();
    mockQueryBikeInventoryFindFirst.mockRejectedValue(42);

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to remove bike");
  });
});
