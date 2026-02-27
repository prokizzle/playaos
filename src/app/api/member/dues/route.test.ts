import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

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

// Mock logger
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

// Mock getDuesTiers to return static DUES_TIERS (avoids Supabase/next/headers dependency)
vi.mock("@/lib/dues-tiers", () => ({
  getDuesTiers: vi.fn(() =>
    Promise.resolve([
      { id: "base", name: "Base", amount: 995, guideline: "", description: "" },
      { id: "standard", name: "Standard", amount: 1747, guideline: "", description: "" },
      { id: "supporter", name: "Supporter", amount: 2747, guideline: "", description: "" },
      { id: "patron", name: "Patron", amount: 3747, guideline: "", description: "" },
    ]),
  ),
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
) {
  mockFrom.mockImplementation((table: string) => {
    if (table === "member_camp_years") {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: () => ({ data: campYearData, error: null }),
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

  it("allows supporter tier when transport mode is burner_air", async () => {
    mockAuth({ transport_mode: "burner_air" }, { selected_dues_tier: null });

    const res = await POST(makeRequest({ tier: "supporter" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.selectedTier).toBe("supporter");
    expect(body.amount).toBe(2747);
  });
});
