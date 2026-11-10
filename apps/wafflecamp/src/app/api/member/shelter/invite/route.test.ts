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
  return new Request("http://localhost/api/member/shelter/invite", {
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

describe("POST /api/member/shelter/invite", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized" });
    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(401);
  });

  // --- Branch coverage: line 21 `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (line 21 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: line 26 invalid schema → 400 ---
  it("returns 400 for invalid request body (line 26 !validated.success branch)", async () => {
    mockAuth();
    const res = await POST(makeRequest({ shelterId: "not-a-uuid", inviteeUserId: "also-not-a-uuid" }));
    expect(res.status).toBe(400);
  });

  // --- Branch coverage: line 38 shelter not found → 404 ---
  it("returns 404 when shelter does not exist (line 38 !shelter branch)", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: null, error: null }),
        }),
      }),
    });
    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toBe("Shelter not found");
  });

  // --- Branch coverage: line 44 `shelter_assignments?.[0]?.count || 0` null chain ---
  it("treats currentOccupants as 0 when shelter_assignments is empty (line 44 || branch)", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: {
                  id: "shelter-1",
                  owner_user_id: "user-1",
                  max_occupants: 4,
                  shelter_assignments: [], // empty array → ?.[0] = undefined → count = 0
                },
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
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });

    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(201);
  });

  // --- Branch coverage: line 45 `shelter.max_occupants ?? 1` right side ---
  it("uses default capacity of 1 when max_occupants is null (line 45 ?? branch)", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({
            data: {
              id: "shelter-1",
              owner_user_id: "user-1",
              max_occupants: null, // ?? 1 → capacity = 1
              shelter_assignments: [{ count: 1 }], // 1 >= 1 → at capacity
            },
            error: null,
          }),
        }),
      }),
    });

    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({ error: "Shelter is at capacity" });
  });

  it("returns 403 if not the shelter owner", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({
            data: {
              id: "shelter-1",
              owner_user_id: "other-user",
              max_occupants: 4,
              shelter_assignments: [{ count: 1 }],
            },
            error: null,
          }),
        }),
      }),
    });

    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(403);
  });

  it("returns 409 if shelter is at capacity", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({
            data: {
              id: "shelter-1",
              owner_user_id: "user-1",
              max_occupants: 2,
              shelter_assignments: [{ count: 2 }],
            },
            error: null,
          }),
        }),
      }),
    });

    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(409);
  });

  it("returns 409 with 'Already invited' when invitee has invited status", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: {
                  id: "shelter-1",
                  owner_user_id: "user-1",
                  max_occupants: 4,
                  shelter_assignments: [{ count: 1 }],
                },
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
              single: () => ({ data: { id: "assign-1", status: "invited" }, error: null }),
            }),
          }),
        }),
      };
    });
    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("Already invited");
  });

  it("returns 409 with 'Already assigned' when invitee has confirmed status", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: {
                  id: "shelter-1",
                  owner_user_id: "user-1",
                  max_occupants: 4,
                  shelter_assignments: [{ count: 1 }],
                },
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
              single: () => ({ data: { id: "assign-1", status: "confirmed" }, error: null }),
            }),
          }),
        }),
      };
    });
    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("Already assigned to this shelter");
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
                data: {
                  id: "shelter-1",
                  owner_user_id: "user-1",
                  max_occupants: 4,
                  shelter_assignments: [{ count: 1 }],
                },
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
      return { insert: vi.fn().mockResolvedValue({ error: new Error("Insert failed") }) };
    });
    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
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
                data: {
                  id: "shelter-1",
                  owner_user_id: "user-1",
                  max_occupants: 4,
                  shelter_assignments: [{ count: 1 }],
                },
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
      return { insert: vi.fn().mockResolvedValue({ error: "plain string error" }) };
    });
    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to invite member");
  });

  it("invites member successfully", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: {
                  id: "shelter-1",
                  owner_user_id: "user-1",
                  max_occupants: 4,
                  shelter_assignments: [{ count: 1 }],
                },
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
      // Insert invitation — cast version returns a promise
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });

    const res = await POST(
      makeRequest({
        shelterId: "00000000-0000-4000-8000-000000000001",
        inviteeUserId: "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(res.status).toBe(201);
  });
});
