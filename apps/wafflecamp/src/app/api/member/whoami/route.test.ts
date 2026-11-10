import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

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

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { GET } = await import("./route");

function makeRequest(): NextRequest {
  return new Request("http://localhost/api/member/whoami", {
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function mockAuth(overrides: Record<string, unknown> = {}) {
  const mockFrom = vi.fn().mockReturnValue({
    select: () => ({
      eq: () => ({
        single: () => ({
          data: {
            id: "user-1",
            name: "Test User",
            email: "test@example.com",
            role: "member",
            status: "approved",
            profile_photo_path: null,
          },
          error: null,
        }),
      }),
    }),
  });
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: { id: "user-1" } as never,
    supabase: { from: mockFrom } as never,
    error: null,
    ...overrides,
  });
  return mockFrom;
}

describe("GET /api/member/whoami", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing authorization header",
    });
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("returns profile data on success", async () => {
    mockAuth();
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe("user-1");
    expect(body.name).toBe("Test User");
    expect(body.email).toBe("test@example.com");
    expect(body.role).toBe("member");
    expect(body.status).toBe("approved");
    expect(body.profilePhotoUrl).toBeNull();
  });

  it("returns 404 when profile is not found", async () => {
    const mockFrom = vi.fn().mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: null, error: { message: "No rows found" } }),
        }),
      }),
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });
    const res = await GET(makeRequest());
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "Profile not found" });
  });

  it("returns 404 when profile data is null with no error", async () => {
    const mockFrom = vi.fn().mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: null, error: null }),
        }),
      }),
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });
    const res = await GET(makeRequest());
    expect(res.status).toBe(404);
  });

  it("returns 500 when an unexpected error is thrown", async () => {
    const mockFrom = vi.fn().mockImplementation(() => {
      throw new Error("DB connection lost");
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to fetch user info" });
  });
});
