import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

const mockServiceFrom = vi.fn();

vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), { status, headers: { "Content-Type": "application/json" } }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } }),
}));

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ from: mockServiceFrom }),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { POST } = await import("./route");

function makeRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/shelter/respond", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function mockAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "user-1" } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: {} as any,
    error: null,
  });
}

describe("POST /api/member/shelter/respond", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized" });
    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001", accept: true }));
    expect(res.status).toBe(401);
  });

  it("returns 404 if invitation not found", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            single: () => ({ data: null, error: null }),
          }),
        }),
      }),
    });
    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001", accept: true }));
    expect(res.status).toBe(404);
  });

  it("returns 400 if assignment is not an invitation", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            single: () => ({
              data: { id: "assign-1", status: "confirmed", user_id: "user-1" },
              error: null,
            }),
          }),
        }),
      }),
    });
    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001", accept: true }));
    expect(res.status).toBe(400);
  });

  it("accepts invitation successfully", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: () => ({
                  data: { id: "assign-1", status: "invited", user_id: "user-1" },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      return {
        update: () => ({
          eq: () => ({ error: null }),
        }),
      };
    });

    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001", accept: true }));
    expect(res.status).toBe(200);
  });

  it("returns 500 with Error message when update throws", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: () => ({
                  data: { id: "assign-1", status: "invited", user_id: "user-1" },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      return {
        update: () => ({
          eq: () => ({ error: new Error("Update failed") }),
        }),
      };
    });
    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001", accept: true }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Update failed");
  });

  it("returns generic message when throws non-Error", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: () => ({
                  data: { id: "assign-1", status: "invited", user_id: "user-1" },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      return {
        update: () => ({
          eq: () => ({ error: "plain string error" }),
        }),
      };
    });
    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001", accept: true }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to respond to invitation");
  });

  it("declines invitation by deleting assignment", async () => {
    mockAuth();
    let callCount = 0;
    const mockDelete = vi.fn().mockReturnValue({
      eq: () => ({ error: null }),
    });
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: () => ({
                  data: { id: "assign-1", status: "invited", user_id: "user-1" },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      return { delete: mockDelete };
    });

    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001", accept: false }));
    expect(res.status).toBe(200);
    expect(mockDelete).toHaveBeenCalled();
  });

  // --- Branch coverage: line 20 `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (line 20 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001", accept: true }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: line 25 `if (!validated.success)` true branch ---
  it("returns 400 for invalid body (missing assignmentId) (line 25 true branch)", async () => {
    mockAuth();
    const res = await POST(makeRequest({ accept: true })); // no assignmentId
    expect(res.status).toBe(400);
  });

  // --- Branch coverage: line 51 `if (deleteError) throw deleteError` true branch ---
  it("returns 500 when delete throws during decline (line 51 true branch)", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: () => ({
                  data: { id: "assign-1", status: "invited", user_id: "user-1" },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      return {
        delete: () => ({ eq: () => ({ error: new Error("Delete failed") }) }),
      };
    });

    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001", accept: false }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Delete failed");
  });
});
