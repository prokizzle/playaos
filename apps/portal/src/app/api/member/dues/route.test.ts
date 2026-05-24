import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

vi.mock("@playa-os/portal-infra/api/auth", () => ({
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
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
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

const mockFindFirstCampYear = vi.fn();
const mockFindFirstProfile = vi.fn();
const mockUpdateChain = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  db: {
    query: {
      memberCampYears: { findFirst: (...args: unknown[]) => mockFindFirstCampYear(...args) },
      profiles: { findFirst: (...args: unknown[]) => mockFindFirstProfile(...args) },
    },
    update: (...args: unknown[]) => mockUpdateChain(...args),
  },
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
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

function mockAuth(transportMode: string | null, selectedDuesTier: string | null = null) {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: "user-1",
      role: "member",
      orgId: "org-1",
      email: "member@example.com",
      name: "Test Member",
      clerkUserId: "clerk-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });
  mockFindFirstCampYear.mockResolvedValue(transportMode !== null ? { transportMode } : null);
  mockFindFirstProfile.mockResolvedValue({ id: "user-1", selectedDuesTier });

  // Mock update chain
  const whereMock = vi.fn().mockResolvedValue(undefined);
  const setMock = vi.fn(() => ({ where: whereMock }));
  mockUpdateChain.mockReturnValue({ set: setMock });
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
    mockAuth(null, null);

    const res = await POST(makeRequest({ tier: "invalid_tier" }));
    expect(res.status).toBe(400);
  });

  it("selects base tier when transport mode is driving", async () => {
    mockAuth("driving", null);

    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.selectedTier).toBe("base");
    expect(body.tierName).toBe("Base");
    expect(body.amount).toBe(995);
  });

  it("rejects base tier when transport mode is burner_air", async () => {
    mockAuth("burner_air", null);

    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("transport mode requires a minimum Supporter tier");
  });

  it("allows supporter tier when transport mode is burner_air", async () => {
    mockAuth("burner_air", null);

    const res = await POST(makeRequest({ tier: "supporter" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.selectedTier).toBe("supporter");
    expect(body.amount).toBe(2747);
  });

  it("returns 401 when user is null with no error message", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: null,
    });

    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 400 when tier is missing from body", async () => {
    mockAuth(null, null);

    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
  });

  it("returns 404 when profile is not found", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: {
        id: "user-1",
        role: "member",
        orgId: "org-1",
        email: "member@example.com",
        name: "Test Member",
        clerkUserId: "clerk-1",
        // biome-ignore lint/suspicious/noExplicitAny: test mock
      } as any,
      error: null,
    });
    mockFindFirstCampYear.mockResolvedValue(null);
    mockFindFirstProfile.mockResolvedValue(null);

    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toBe("Profile not found");
  });

  it("returns 500 on unexpected error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: {
        id: "user-1",
        role: "member",
        orgId: "org-1",
        email: "member@example.com",
        name: "Test Member",
        clerkUserId: "clerk-1",
        // biome-ignore lint/suspicious/noExplicitAny: test mock
      } as any,
      error: null,
    });
    mockFindFirstCampYear.mockRejectedValue(new Error("DB error"));

    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to select dues tier");
  });
});
