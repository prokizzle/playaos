import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");

function chainResult(data: unknown, error: unknown = null) {
  const terminal = { data, error };
  return {
    ...terminal,
    eq: () => chainResult(data, error),
    update: () => chainResult(data, error),
  };
}

function mockAuthWith(supabaseOverrides?: Record<string, unknown>) {
  const supabase = { from: mockFrom, ...supabaseOverrides };
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "user-1" } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: supabase as any,
    error: null,
  });
}

function makeRequest(): NextRequest {
  return new Request("http://localhost/api/member/rideshare/offer/offer-1", {
    method: "DELETE",
  }) as unknown as NextRequest;
}

const { DELETE } = await import("./route");

describe("DELETE /api/member/rideshare/offer/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when authentication fails", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      supabase: null,
      error: "Unauthorized",
    });

    const res = await DELETE(makeRequest(), { params: Promise.resolve({ id: "offer-1" }) });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  // --- Branch coverage: line 14 `error || "Unauthorized"` right side ---
  it("returns 401 with 'Unauthorized' when user and error are both null (line 14 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, supabase: null, error: null });

    const res = await DELETE(makeRequest(), { params: Promise.resolve({ id: "offer-1" }) });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 500 when DB update fails", async () => {
    mockAuthWith();
    mockFrom.mockReturnValue(chainResult(null, { message: "db error" }));

    const res = await DELETE(makeRequest(), { params: Promise.resolve({ id: "offer-1" }) });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to cancel ride offer");
  });

  it("returns 500 when an unexpected error is thrown", async () => {
    mockAuthWith();
    mockFrom.mockImplementation(() => {
      throw new Error("unexpected");
    });

    const res = await DELETE(makeRequest(), { params: Promise.resolve({ id: "offer-1" }) });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to cancel ride offer");
  });

  it("returns 200 with cancelled:true on success", async () => {
    mockAuthWith();
    mockFrom.mockReturnValue(chainResult(null, null));

    const res = await DELETE(makeRequest(), { params: Promise.resolve({ id: "offer-1" }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.cancelled).toBe(true);
  });
});
