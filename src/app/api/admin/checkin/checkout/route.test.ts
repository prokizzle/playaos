import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockQueryCheckinLogFindFirst = vi.fn();
const mockUpdate = vi.fn();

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
      checkinLog: { findFirst: (...args: unknown[]) => mockQueryCheckinLogFindFirst(...args) },
    },
    update: (...args: unknown[]) => mockUpdate(...args),
  },
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { POST } = await import("./route");

function makeRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/admin/checkin/checkout", {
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

describe("POST /api/admin/checkin/checkout", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await POST(makeRequest({ checkinId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(401);
  });

  it("returns 404 if check-in not found", async () => {
    mockAdminAuth();
    mockQueryCheckinLogFindFirst.mockResolvedValue(null);

    const res = await POST(makeRequest({ checkinId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(404);
  });

  it("returns 409 if already checked out", async () => {
    mockAdminAuth();
    mockQueryCheckinLogFindFirst.mockResolvedValue({ id: "checkin-1", checkedOutAt: "2026-02-08T18:00:00Z" });

    const res = await POST(makeRequest({ checkinId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(409);
  });

  it("checks out member successfully", async () => {
    mockAdminAuth();
    mockQueryCheckinLogFindFirst.mockResolvedValue({ id: "checkin-1", checkedOutAt: null });

    const whereMock = vi.fn().mockResolvedValue([]);
    const setMock = vi.fn().mockReturnValue({ where: whereMock });
    mockUpdate.mockReturnValue({ set: setMock });

    const res = await POST(makeRequest({ checkinId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.checkedOutAt).toBeDefined();
  });

  it("returns 403 if user is not admin", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: {
        id: "member-1",
        role: "member",
        orgId: "org-1",
        email: "member@example.com",
        name: "Regular Member",
        clerkUserId: "clerk-member-1",
        // biome-ignore lint/suspicious/noExplicitAny: test mock
      } as any,
      error: null,
    });

    const res = await POST(makeRequest({ checkinId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(403);
  });

  it("allows super_admin to check out", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: {
        id: "super-admin-1",
        role: "super_admin",
        orgId: "org-1",
        email: "super@example.com",
        name: "Super Admin",
        clerkUserId: "clerk-super-1",
        // biome-ignore lint/suspicious/noExplicitAny: test mock
      } as any,
      error: null,
    });
    mockQueryCheckinLogFindFirst.mockResolvedValue({ id: "checkin-1", checkedOutAt: null });

    const whereMock = vi.fn().mockResolvedValue([]);
    const setMock = vi.fn().mockReturnValue({ where: whereMock });
    mockUpdate.mockReturnValue({ set: setMock });

    const res = await POST(makeRequest({ checkinId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(200);
  });

  it("returns 400 if checkinId is not a valid UUID", async () => {
    mockAdminAuth();

    const res = await POST(makeRequest({ checkinId: "not-a-uuid" }));
    expect(res.status).toBe(400);
  });

  it("returns 500 with error message on unexpected Error", async () => {
    mockAdminAuth();
    mockQueryCheckinLogFindFirst.mockRejectedValue(new Error("DB connection failed"));

    const res = await POST(makeRequest({ checkinId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB connection failed");
  });

  it("returns 500 with fallback message on non-Error thrown", async () => {
    mockAdminAuth();
    mockQueryCheckinLogFindFirst.mockRejectedValue("some string error");

    const res = await POST(makeRequest({ checkinId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to check out member");
  });
});
