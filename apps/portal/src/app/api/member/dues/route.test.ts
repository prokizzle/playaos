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
  addBreadcrumb: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

const mockFeeTiersSelect = vi.fn();
const mockFindFirstCampYear = vi.fn();
const mockFindFirstProfile = vi.fn();
const mockCommitmentsSelect = vi.fn();
const mockMemberCommitmentsSelect = vi.fn();
const mockMemberAddOnsSelect = vi.fn();
const mockUpdateChain = vi.fn();

// dbAdmin.select() is called multiple times for different tables (feeTiers,
// commitments, memberCommitments, memberAddOns). Route the chain to the
// correct mock by inspecting the selected columns object.
type SelectColumns = Record<string, { name?: string }>;
function selectRouter(columns: SelectColumns) {
  const keys = Object.keys(columns);
  if (keys.includes("eligibilityRules")) return mockFeeTiersSelect();
  if (keys.includes("commitmentId")) return mockMemberCommitmentsSelect();
  if (keys.length === 1 && keys[0] === "id") return mockMemberAddOnsSelect();
  return mockCommitmentsSelect();
}

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      memberCampYears: { findFirst: (...args: unknown[]) => mockFindFirstCampYear(...args) },
      profiles: { findFirst: (...args: unknown[]) => mockFindFirstProfile(...args) },
    },
    select: (columns: SelectColumns) => selectRouter(columns),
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

type FeeTierRow = {
  id: string;
  name: string;
  displayName: string;
  amount: string;
  eligibilityRules: unknown[];
};

function chain<T>(result: T[]) {
  return {
    from: () => ({
      where: () => ({
        limit: () => Promise.resolve(result),
      }),
    }),
  };
}

function whereChain<T>(result: T[]) {
  return {
    from: () => ({
      where: () => Promise.resolve(result),
    }),
  };
}

function setupDefaultMocks(tierRow: FeeTierRow | null) {
  mockFeeTiersSelect.mockReturnValue(chain(tierRow ? [tierRow] : []));
  mockCommitmentsSelect.mockReturnValue(whereChain([]));
  mockMemberCommitmentsSelect.mockReturnValue(whereChain([]));
  mockMemberAddOnsSelect.mockReturnValue(whereChain([]));
  mockFindFirstCampYear.mockResolvedValue({ transportMode: null });
  mockFindFirstProfile.mockResolvedValue({ id: "user-1", selectedDuesTier: null });

  const whereMock = vi.fn().mockResolvedValue(undefined);
  const setMock = vi.fn(() => ({ where: whereMock }));
  mockUpdateChain.mockReturnValue({ set: setMock });
}

function mockUser() {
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
    mockUser();
    setupDefaultMocks(null);

    const res = await POST(makeRequest({ tier: "invalid_tier" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Invalid tier");
  });

  it("accepts tier with no eligibility rules", async () => {
    mockUser();
    setupDefaultMocks({
      id: "tier-1",
      name: "base",
      displayName: "Base",
      amount: "995",
      eligibilityRules: [],
    });

    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.selectedTier).toBe("base");
    expect(body.tierName).toBe("Base");
    expect(body.amount).toBe(995);
  });

  it("rejects tier when eligibility rules are not met", async () => {
    mockUser();
    setupDefaultMocks({
      id: "tier-1",
      name: "supporter",
      displayName: "Supporter",
      amount: "2747",
      eligibilityRules: [
        {
          source: "add_on",
          addOnId: "00000000-0000-0000-0000-000000000001",
          op: "purchased",
        },
      ],
    });

    const res = await POST(makeRequest({ tier: "supporter" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBeTruthy();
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
    mockUser();
    setupDefaultMocks(null);

    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
  });

  it("returns 404 when profile is not found", async () => {
    mockUser();
    setupDefaultMocks({
      id: "tier-1",
      name: "base",
      displayName: "Base",
      amount: "995",
      eligibilityRules: [],
    });
    mockFindFirstProfile.mockResolvedValue(null);

    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toBe("Profile not found");
  });

  it("returns 500 on unexpected error", async () => {
    mockUser();
    mockFeeTiersSelect.mockImplementation(() => {
      throw new Error("DB error");
    });

    const res = await POST(makeRequest({ tier: "base" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to select dues tier");
  });
});
