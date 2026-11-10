import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

// --- Mocks ---

const mockFrom = vi.fn();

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

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { POST } = await import("./route");

const validBody = {
  departureCity: "San Francisco",
  departureDate: "2026-08-24",
  seatsAvailable: 2,
  seatsTotal: 4,
};

function makeRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/rideshare/offer", {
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
    supabase: { from: mockFrom } as any,
    error: null,
  });
}

describe("POST /api/member/rideshare/offer", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(401);
  });

  it("returns 401 with Unauthorized fallback when the error is empty and user is missing", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 400 for missing required fields", async () => {
    mockAuth();
    const res = await POST(makeRequest({ departureCity: "SF" }));
    expect(res.status).toBe(400);
  });

  it("creates offer and returns 201 with id", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      insert: () => ({
        select: () => ({
          single: () => ({ data: { id: "offer-1" }, error: null }),
        }),
      }),
    });

    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("offer-1");
  });

  it("returns 500 when insert returns error", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      insert: () => ({
        select: () => ({
          single: () => ({ data: null, error: { message: "DB error" } }),
        }),
      }),
    });

    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to create ride offer");
  });

  it("returns 500 from catch block when insert throws", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      insert: () => {
        throw new Error("Connection lost");
      },
    });

    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to create ride offer");
  });
});
