import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockQueryCheckinLogFindFirst = vi.fn();
const mockUpdate = vi.fn();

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
      checkinLog: { findFirst: (...args: unknown[]) => mockQueryCheckinLogFindFirst(...args) },
    },
    update: (...args: unknown[]) => mockUpdate(...args),
  },
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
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
    const res = await POST(makeRequest({ checkinId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(401);
  });

  it("returns 404 if check-in not found", async () => {
    mockAdminAuth();
    mockQueryCheckinLogFindFirst.mockResolvedValue(null);

    const res = await POST(makeRequest({ checkinId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(404);
  });

  it("returns 409 if already checked out", async () => {
    mockAdminAuth();
    mockQueryCheckinLogFindFirst.mockResolvedValue({ id: "checkin-1", checkedOutAt: "2026-02-08T18:00:00Z" });

    const res = await POST(makeRequest({ checkinId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(409);
  });

  it("checks out member successfully", async () => {
    mockAdminAuth();
    mockQueryCheckinLogFindFirst.mockResolvedValue({ id: "checkin-1", checkedOutAt: null });

    const whereMock = vi.fn().mockResolvedValue([]);
    const setMock = vi.fn().mockReturnValue({ where: whereMock });
    mockUpdate.mockReturnValue({ set: setMock });

    const res = await POST(makeRequest({ checkinId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.checkedOutAt).toBeDefined();
  });
});
