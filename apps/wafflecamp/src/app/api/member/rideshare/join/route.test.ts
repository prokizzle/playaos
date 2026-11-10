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
const { POST } = await import("./route");

const validOfferId = "550e8400-e29b-41d4-a716-446655440000";

function makeRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/rideshare/join", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function mockAuth(insertResult: { data: { id: string } | null; error: { code?: string; message: string } | null }) {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: { id: "user-1" } as never,
    supabase: {
      from: () => ({
        insert: () => ({
          select: () => ({
            single: () => insertResult,
          }),
        }),
      }),
    } as never,
    error: null,
  });
}

describe("POST /api/member/rideshare/join", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing authorization header",
    });
    const res = await POST(makeRequest({ offerId: validOfferId }));
    expect(res.status).toBe(401);
  });

  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await POST(makeRequest({ offerId: validOfferId }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("returns 400 for invalid schema (non-UUID offerId)", async () => {
    mockAuth({ data: null, error: null });
    const res = await POST(makeRequest({ offerId: "not-a-uuid" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 for missing offerId", async () => {
    mockAuth({ data: null, error: null });
    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
  });

  it("returns 409 when already requested (unique constraint violation)", async () => {
    mockAuth({ data: null, error: { code: "23505", message: "duplicate key" } });
    const res = await POST(makeRequest({ offerId: validOfferId }));
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({ error: "You have already requested to join this ride" });
  });

  it("returns 500 when insert fails with non-unique error", async () => {
    mockAuth({ data: null, error: { code: "42501", message: "permission denied" } });
    const res = await POST(makeRequest({ offerId: validOfferId }));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to join ride" });
  });

  it("returns 201 with id and status on success", async () => {
    mockAuth({ data: { id: "passenger-1" }, error: null });
    const res = await POST(makeRequest({ offerId: validOfferId }));
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toEqual({ id: "passenger-1", status: "pending" });
  });

  it("returns 500 when unexpected error is thrown (catch block)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" } as never,
      supabase: {
        from: () => {
          throw new Error("DB unavailable");
        },
      } as never,
      error: null,
    });
    const res = await POST(makeRequest({ offerId: validOfferId }));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to join ride" });
  });
});
