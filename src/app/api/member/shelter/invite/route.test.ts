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
        shelterId: "00000000-0000-0000-0000-000000000001",
        inviteeUserId: "00000000-0000-0000-0000-000000000002",
      }),
    );
    expect(res.status).toBe(401);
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
        shelterId: "00000000-0000-0000-0000-000000000001",
        inviteeUserId: "00000000-0000-0000-0000-000000000002",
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
        shelterId: "00000000-0000-0000-0000-000000000001",
        inviteeUserId: "00000000-0000-0000-0000-000000000002",
      }),
    );
    expect(res.status).toBe(409);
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
        shelterId: "00000000-0000-0000-0000-000000000001",
        inviteeUserId: "00000000-0000-0000-0000-000000000002",
      }),
    );
    expect(res.status).toBe(201);
  });
});
