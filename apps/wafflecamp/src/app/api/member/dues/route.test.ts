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

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { POST } = await import("./route");

function makeRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/dues", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function mockAuth(
  campYearData: { transport_mode: string | null } | null,
  profileData?: Record<string, unknown>,
  updateError?: { message: string },
  campYearError?: { message: string },
) {
  mockFrom.mockImplementation((table: string) => {
    if (table === "member_camp_years") {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: () => ({ data: campYearData, error: campYearError ?? null }),
            }),
          }),
        }),
      };
    }
    // profiles table
    return {
      select: () => ({
        eq: () => ({
          single: () => ({ data: profileData ?? { selected_dues_tier: null }, error: null }),
        }),
      }),
      update: () => ({
        eq: () => ({ error: updateError ?? null }),
      }),
    };
  });

  const supabase = { from: mockFrom };

  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "user-1" } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: supabase as any,
    error: null,
  });
}

describe("POST /api/member/dues", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Invalid or expired token",
    });

    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(401);
  });

  // --- Branch coverage: line 22 `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (line 22 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: line 51 `profileError || !profile` — profileError null but profile null ---
  it("returns 404 when profile is null with no error (line 51 !profile branch)", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "member_camp_years") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            single: () => ({ data: null, error: null }),
          }),
        }),
      };
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toMatchObject({ error: expect.any(String) });
  });

  it("returns 400 when tier is invalid", async () => {
    mockAuth({ transport_mode: null }, { selected_dues_tier: null });

    const res = await POST(makeRequest({ tier: "invalid_tier" }));
    expect(res.status).toBe(400);
  });

  it("selects base tier when transport mode is driving", async () => {
    mockAuth({ transport_mode: "driving" }, { selected_dues_tier: null });

    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.selectedTier).toBe("base");
    expect(body.tierName).toBe("Base");
    expect(body.amount).toBe(995);
  });

  it("rejects base tier when transport mode is burner_air", async () => {
    mockAuth({ transport_mode: "burner_air" }, { selected_dues_tier: null });

    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("transport mode requires a minimum Supporter tier");
  });

  it("returns 404 when profile not found", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "member_camp_years") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () => ({ data: null, error: null }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            single: () => ({ data: null, error: { message: "Not found" } }),
          }),
        }),
      };
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(404);
  });

  it("returns 500 when update fails", async () => {
    mockAuth({ transport_mode: null }, { selected_dues_tier: null }, { message: "Update failed" });

    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to save tier selection");
  });

  it("allows supporter tier when transport mode is burner_air", async () => {
    mockAuth({ transport_mode: "burner_air" }, { selected_dues_tier: null });

    const res = await POST(makeRequest({ tier: "supporter" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.selectedTier).toBe("supporter");
    expect(body.amount).toBe(2747);
  });

  // --- Branch coverage: line 55 `campYear?.transport_mode` ?. null branch (null campYear) ---
  it("allows any tier when member has no camp year record (line 55 ?. null branch)", async () => {
    mockAuth(null, { selected_dues_tier: null });

    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.selectedTier).toBe("base");
  });

  // --- Branch coverage: lines 81-82 — generic catch block ---
  it("returns 500 when an unexpected error is thrown (lines 81-82 catch block)", async () => {
    mockFrom.mockImplementation(() => {
      throw new Error("Unexpected failure");
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockFrom } as any,
      error: null,
    });

    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to select dues tier");
  });
});

it("rejects a captured dues selection after account switch before accessing member data", async () => {
  vi.clearAllMocks();
  mockAuth(null);
  const response = await POST(makeRequest({ tier: "supporter", expectedUserId: "previous-account" }));
  expect(response.status).toBe(409);
  expect(mockFrom).not.toHaveBeenCalled();
});

it("accepts a dues selection bound to the current account", async () => {
  vi.clearAllMocks();
  mockAuth(null);
  expect((await POST(makeRequest({ tier: "supporter", expectedUserId: "user-1" }))).status).toBe(200);
});

it("fails transport eligibility reads before selecting or updating the profile", async () => {
  vi.clearAllMocks();
  mockAuth(null, undefined, undefined, { message: "Transport read failed" });
  const response = await POST(makeRequest({ tier: "base", expectedUserId: "user-1" }));
  expect(response.status).toBe(500);
  expect(mockFrom).toHaveBeenCalledTimes(1);
  expect(mockFrom).toHaveBeenCalledWith("member_camp_years");
});
