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
  return new Request("http://localhost/api/member/shelter/join", {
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

describe("POST /api/member/shelter/join", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized" });
    const res = await POST(makeRequest({ shelterId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 for missing shelterId", async () => {
    mockAuth();
    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
  });

  it("returns 404 if shelter not found", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: null, error: null }),
        }),
      }),
    });
    const res = await POST(makeRequest({ shelterId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(404);
  });

  it("returns 409 if shelter is at capacity", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({
            data: { id: "shelter-1", max_occupants: 2, shelter_assignments: [{ count: 2 }] },
            error: null,
          }),
        }),
      }),
    });
    const res = await POST(makeRequest({ shelterId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(409);
  });

  it("returns 409 if already assigned", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: { id: "shelter-1", max_occupants: 4, shelter_assignments: [{ count: 1 }] },
                error: null,
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              single: () => ({ data: { id: "existing" }, error: null }),
            }),
          }),
        }),
      };
    });
    const res = await POST(makeRequest({ shelterId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(409);
  });

  it("joins shelter successfully", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: { id: "shelter-1", max_occupants: 4, shelter_assignments: [{ count: 1 }] },
                error: null,
              }),
            }),
          }),
        };
      }
      if (callCount === 2) {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: () => ({ data: null, error: null }),
              }),
            }),
          }),
        };
      }
      return { insert: () => ({ error: null }) };
    });

    const res = await POST(makeRequest({ shelterId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(201);
  });
});
