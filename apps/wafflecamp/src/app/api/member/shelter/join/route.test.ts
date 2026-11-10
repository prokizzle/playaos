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
    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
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
    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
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
    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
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
    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(409);
  });

  it("returns 500 with Error message when insert fails", async () => {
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
      return { insert: () => ({ error: new Error("Insert failed") }) };
    });
    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Insert failed");
  });

  it("returns generic message when insert throws non-Error", async () => {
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
      return { insert: () => ({ error: "plain string error" }) };
    });
    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to join shelter");
  });

  // --- Branch coverage: line 19 `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (line 19 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: line 38 `shelter_assignments?.[0]?.count || 0` right side (empty array) ---
  it("treats currentOccupants as 0 when shelter_assignments is empty (line 38 || branch)", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: { id: "shelter-1", max_occupants: 4, shelter_assignments: [] }, // empty → 0 occupants
                error: null,
              }),
            }),
          }),
        };
      }
      if (callCount === 2) {
        return {
          select: () => ({ eq: () => ({ eq: () => ({ single: () => ({ data: null, error: null }) }) }) }),
        };
      }
      return { insert: () => ({ error: null }) };
    });

    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(201);
  });

  // --- Branch coverage: line 39 `max_occupants ?? 1` right side (null max_occupants) ---
  it("uses default capacity of 1 when max_occupants is null (line 39 ?? branch)", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({
            data: { id: "shelter-1", max_occupants: null, shelter_assignments: [{ count: 1 }] }, // 1 >= 1 → at capacity
            error: null,
          }),
        }),
      }),
    });

    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({ error: "Shelter is at capacity" });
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

    const res = await POST(makeRequest({ shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(201);
  });
});
