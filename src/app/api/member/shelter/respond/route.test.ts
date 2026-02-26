import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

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
    const res = await POST(makeRequest({ assignmentId: "00000000-0000-0000-0000-000000000001", accept: true }));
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
    const res = await POST(makeRequest({ assignmentId: "00000000-0000-0000-0000-000000000001", accept: true }));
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
    const res = await POST(makeRequest({ assignmentId: "00000000-0000-0000-0000-000000000001", accept: true }));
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

    const res = await POST(makeRequest({ assignmentId: "00000000-0000-0000-0000-000000000001", accept: true }));
    expect(res.status).toBe(200);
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

    const res = await POST(makeRequest({ assignmentId: "00000000-0000-0000-0000-000000000001", accept: false }));
    expect(res.status).toBe(200);
    expect(mockDelete).toHaveBeenCalled();
  });
});
