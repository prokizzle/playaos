import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

// --- Mocks ---

const mockFrom = vi.fn();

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

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { DELETE } = await import("./route");

function makeDeleteRequest(): NextRequest {
  return new Request("http://localhost/api/member/bikes/rental-1", {
    method: "DELETE",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

const params = Promise.resolve({ id: "rental-1" });

describe("DELETE /api/member/bikes/:id", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Invalid or expired token",
    });

    const res = await DELETE(makeDeleteRequest(), { params });
    expect(res.status).toBe(401);
  });

  it("returns 401 with 'Unauthorized' fallback when user is null and the error is empty (line 14 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));

    const res = await DELETE(makeDeleteRequest(), { params });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("cancels reservation successfully", async () => {
    mockFrom.mockImplementation(() => ({
      update: () => ({
        eq: () => ({
          eq: () => ({
            not: () => ({
              select: () => ({ data: [{ id: "rental-1" }], error: null, count: 1 }),
            }),
          }),
        }),
      }),
    }));

    const supabase = { from: mockFrom };
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: supabase as any,
      error: null,
    });

    const res = await DELETE(makeDeleteRequest(), { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.cancelled).toBe(true);
  });

  it("returns 500 when update fails", async () => {
    mockFrom.mockImplementation(() => ({
      update: () => ({
        eq: () => ({
          eq: () => ({
            not: () => ({
              select: () => ({ data: null, error: { message: "Update failed" }, count: 0 }),
            }),
          }),
        }),
      }),
    }));

    const supabase = { from: mockFrom };
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: supabase as any,
      error: null,
    });

    const res = await DELETE(makeDeleteRequest(), { params });
    expect(res.status).toBe(500);
  });

  it("returns 500 when supabase throws unexpectedly (lines 35-36 catch block)", async () => {
    mockFrom.mockImplementation(() => {
      throw new Error("Unexpected DB error");
    });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await DELETE(makeDeleteRequest(), { params });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to cancel reservation");
  });
});
