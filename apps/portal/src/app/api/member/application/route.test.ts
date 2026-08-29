import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Mobile application submit had no route-level tests after PLA-1102 scoped referral
 * lookup to eligible roles via findEligibleReferrerByCode. The DB helper is covered,
 * but this HTTP adapter is what WaffleCamp hits — duplicate-year guard, validation,
 * and referredByUserId wiring need to stay wired.
 */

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

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

const mockFindEligibleReferrerByCode = vi.fn();
vi.mock("@playa-os/db", () => ({
  findEligibleReferrerByCode: (...args: unknown[]) => mockFindEligibleReferrerByCode(...args),
}));

const mockAppFindFirst = vi.fn();
const mockProfileFindFirst = vi.fn();
const mockProfileUpdateWhere = vi.fn().mockResolvedValue(undefined);
const mockUpdateReturning = vi.fn().mockResolvedValue([{ id: "app-draft-1" }]);
const mockInsertValues = vi.fn();
const mockInsertReturning = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      applications: { findFirst: (...args: unknown[]) => mockAppFindFirst(...args) },
      profiles: { findFirst: (...args: unknown[]) => mockProfileFindFirst(...args) },
    },
    update: () => ({
      set: () => ({
        where: (...args: unknown[]) => {
          mockProfileUpdateWhere(...args);
          return {
            returning: (...args: unknown[]) => mockUpdateReturning(...args),
          };
        },
      }),
    }),
    insert: () => ({
      values: (row: unknown) => {
        mockInsertValues(row);
        return {
          returning: (...args: unknown[]) => mockInsertReturning(...args),
        };
      },
    }),
  },
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { GET, POST } = await import("./route");

const CURRENT_YEAR = new Date().getFullYear();

const validApplication = {
  firstName: "River",
  lastName: "Camper",
  phone: "5551234567",
  referralCode: "FRIEND42",
  howHeard: "friend",
  burningManBefore: "no" as const,
  shelterType: "shiftpod_tent" as const,
  ticketStatus: "have_ticket" as const,
  buildAvailable: false,
  strikeAvailable: false,
  aboutYourself: "I have been dreaming about joining this camp for many years now.",
  agreesToPrinciples: true as const,
};

function makeGetRequest(): NextRequest {
  return new Request("http://localhost/api/member/application", {
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function makePostRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/application", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function mockMemberAuth(userId = "user-1") {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: userId,
      role: "member",
      orgId: "org-1",
      email: "member@example.com",
      supabaseUserId: "sb-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });
}

describe("GET /api/member/application", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Invalid or expired token",
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns hasApplication false when no row exists for the active year", async () => {
    mockMemberAuth();
    mockAppFindFirst.mockResolvedValue(null);
    mockProfileFindFirst.mockResolvedValue({
      name: "River Camper",
      email: "member@example.com",
      phone: null,
      status: "registered",
      role: "member",
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.hasApplication).toBe(false);
    expect(body.application).toBeNull();
    expect(body.profile.firstName).toBe("River");
  });
});

describe("POST /api/member/application", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMemberAuth();
    mockFindEligibleReferrerByCode.mockResolvedValue({ id: "referrer-1" });
    mockAppFindFirst.mockResolvedValue(null);
    mockInsertReturning.mockResolvedValue([{ id: "app-new" }]);
    mockProfileFindFirst.mockResolvedValue({ status: "registered" });
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Unauthorized",
      status: 401,
    });

    const res = await POST(makePostRequest(validApplication));
    expect(res.status).toBe(401);
  });

  it("returns 400 when validation fails", async () => {
    const res = await POST(
      makePostRequest({
        ...validApplication,
        aboutYourself: "too short",
      }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/50 characters/i);
  });

  it("returns 400 when a non-draft application already exists for the year", async () => {
    mockAppFindFirst.mockResolvedValue({ id: "app-existing", status: "pending" });

    const res = await POST(makePostRequest(validApplication));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/already submitted/i);
    expect(mockFindEligibleReferrerByCode).not.toHaveBeenCalled();
  });

  it("updates an existing draft application through the update().returning() path", async () => {
    mockAppFindFirst.mockResolvedValue({ id: "app-draft", status: "draft" });
    mockUpdateReturning.mockResolvedValue([{ id: "app-draft-1" }]);

    const res = await POST(makePostRequest(validApplication));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.applicationId).toBe("app-draft-1");

    expect(mockProfileUpdateWhere).toHaveBeenCalled();
    expect(mockUpdateReturning).toHaveBeenCalled();
  });

  it("resolves referral codes through findEligibleReferrerByCode and stores referredByUserId", async () => {
    const res = await POST(makePostRequest(validApplication));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.applicationId).toBe("app-new");

    expect(mockFindEligibleReferrerByCode).toHaveBeenCalledWith("org-1", "FRIEND42");
    const inserted = mockInsertValues.mock.calls[0]?.[0] as { referredByUserId?: string; year?: number };
    expect(inserted?.referredByUserId).toBe("referrer-1");
    expect(inserted?.year).toBe(CURRENT_YEAR);
  });

  it("stores null referredByUserId when the code does not match an eligible referrer", async () => {
    mockFindEligibleReferrerByCode.mockResolvedValue(null);

    const res = await POST(makePostRequest(validApplication));
    expect(res.status).toBe(200);

    const inserted = mockInsertValues.mock.calls[0]?.[0] as { referredByUserId?: string | null };
    expect(inserted?.referredByUserId).toBeNull();
  });
});
