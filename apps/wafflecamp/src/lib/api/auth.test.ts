import { type NextRequest, NextResponse } from "next/server";

import { describe, expect, it, vi } from "vitest";

const mockGetUser = vi.fn();

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: {
      getUser: mockGetUser,
    },
  }),
}));

vi.mock("@/lib/supabase/env", () => ({
  getSupabaseUrl: vi.fn(() => "https://test.supabase.co"),
  getSupabasePublishableKey: vi.fn(() => "test-anon-key"),
}));

import { apiError, apiSuccess, getAuthenticatedUser } from "./auth";

function makeRequest(authHeader: string | null): NextRequest {
  const headers = new Headers();
  if (authHeader !== null) {
    headers.set("authorization", authHeader);
  }
  return { headers } as unknown as NextRequest;
}

describe("getAuthenticatedUser", () => {
  it("returns error when Authorization header is missing", async () => {
    const req = makeRequest(null);
    const result = await getAuthenticatedUser(req);
    expect(result.user).toBeNull();
    expect(result.error).toBe("Missing or invalid authorization header");
  });

  it("returns error when Authorization header does not start with Bearer", async () => {
    const req = makeRequest("Basic abc123");
    const result = await getAuthenticatedUser(req);
    expect(result.user).toBeNull();
    expect(result.error).toBe("Missing or invalid authorization header");
  });

  it("returns error when Supabase env vars are missing", async () => {
    const { getSupabaseUrl, getSupabasePublishableKey } = await import("@/lib/supabase/env");
    vi.mocked(getSupabaseUrl).mockReturnValueOnce(null as unknown as string);
    vi.mocked(getSupabasePublishableKey).mockReturnValueOnce(null as unknown as string);

    const req = makeRequest("Bearer valid-token");
    const result = await getAuthenticatedUser(req);
    expect(result.user).toBeNull();
    expect(result.error).toBe("Supabase environment variables not configured");
  });

  it("returns error when token is invalid", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error: { message: "Invalid JWT" } });
    const req = makeRequest("Bearer bad-token");
    const result = await getAuthenticatedUser(req);
    expect(result.user).toBeNull();
    expect(result.error).toBe("Invalid or expired token");
  });

  it("returns user when token is valid", async () => {
    const mockUser = { id: "user-123", email: "test@example.com" };
    mockGetUser.mockResolvedValueOnce({ data: { user: mockUser }, error: null });
    const req = makeRequest("Bearer valid-token");
    const result = await getAuthenticatedUser(req);
    expect(result.user).toEqual(mockUser);
    expect(result.error).toBeNull();
  });
});

describe("apiError", () => {
  it("returns JSON response with error message and status", () => {
    const response = apiError("Not found", 404);
    expect(response).toBeInstanceOf(NextResponse);
  });

  it("passes an upstream Retry-After on with a 429", () => {
    const response = apiError("Too Many Requests", 429, { retryAfter: 23 });
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("23");
  });

  it("sends no Retry-After when the source has none or the status is not 429", () => {
    expect(apiError("Too Many Requests", 429, {}).headers.get("Retry-After")).toBeNull();
    expect(apiError("Unavailable", 503, { retryAfter: 5 }).headers.get("Retry-After")).toBeNull();
  });
});

describe("apiSuccess", () => {
  it("returns JSON response with data and default 200 status", () => {
    const response = apiSuccess({ ok: true });
    expect(response).toBeInstanceOf(NextResponse);
  });

  it("accepts a custom status code", () => {
    const response = apiSuccess({ created: true }, 201);
    expect(response).toBeInstanceOf(NextResponse);
  });
});
