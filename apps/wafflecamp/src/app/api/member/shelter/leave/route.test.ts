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
  return new Request("http://localhost/api/member/shelter/leave", {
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

describe("POST /api/member/shelter/leave", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized" });
    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(401);
  });

  it("returns 404 if assignment not found", async () => {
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
    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(404);
  });

  it("returns 403 if user is the owner", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            single: () => ({ data: { id: "assign-1", is_owner: true }, error: null }),
          }),
        }),
      }),
    });
    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(403);
  });

  it("returns 500 with Error message when delete fails", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: () => ({ data: { id: "assign-1", is_owner: false }, error: null }),
              }),
            }),
          }),
        };
      }
      return {
        delete: () => ({
          eq: () => ({ error: new Error("Delete failed") }),
        }),
      };
    });
    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Delete failed");
  });

  it("returns generic message when delete throws non-Error", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: () => ({ data: { id: "assign-1", is_owner: false }, error: null }),
              }),
            }),
          }),
        };
      }
      return {
        delete: () => ({
          eq: () => ({ error: "plain string error" }),
        }),
      };
    });
    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to leave shelter");
  });

  // --- Branch coverage: line 19 `error || "Unauthorized"` right side (user null, error null) ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (line 19 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  // --- Branch coverage: lines 23-24 — validation error (invalid UUID) ---
  it("returns 400 when assignmentId is not a valid UUID (lines 23-24 validation branch)", async () => {
    mockAuth();
    const res = await POST(makeRequest({ assignmentId: "not-a-uuid" }));
    expect(res.status).toBe(400);
  });

  it("leaves shelter successfully", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: () => ({ data: { id: "assign-1", is_owner: false }, error: null }),
              }),
            }),
          }),
        };
      }
      return {
        delete: () => ({
          eq: () => ({ error: null }),
        }),
      };
    });

    const res = await POST(makeRequest({ assignmentId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(200);
  });
});
