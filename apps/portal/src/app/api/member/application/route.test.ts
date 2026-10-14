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
const mockProfileSet = vi.fn();
const mockTransaction = vi.fn();
const mockInsertValues = vi.fn();
const mockInsertReturning = vi.fn();

vi.mock("@playa-os/db/client", () => {
  const client = {
    select: () => ({
      from: () => ({
        where: (...args: unknown[]) => ({
          for: () => ({
            limit: async () => {
              const profile = await mockProfileFindFirst(...args);
              return profile ? [profile] : [];
            },
          }),
        }),
      }),
    }),
    query: {
      applications: { findFirst: (...args: unknown[]) => mockAppFindFirst(...args) },
      profiles: { findFirst: (...args: unknown[]) => mockProfileFindFirst(...args) },
    },
    update: () => ({
      set: (data: unknown) => {
        mockProfileSet(data);
        return {
          where: (...args: unknown[]) => {
            mockProfileUpdateWhere(...args);
            return {
              returning: (...args: unknown[]) => mockUpdateReturning(...args),
            };
          },
        };
      },
    }),
    insert: () => ({
      values: (row: unknown) => {
        mockInsertValues(row);
        return {
          returning: (...args: unknown[]) => mockInsertReturning(...args),
        };
      },
    }),
  };
  return {
    dbAdmin: {
      ...client,
      transaction: async (callback: (tx: typeof client) => Promise<unknown>) => {
        mockTransaction(client);
        return callback(client);
      },
    },
  };
});

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { GET, POST, PATCH } = await import("./route");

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

  it("returns the duplicate message when an already pending member submits again", async () => {
    mockProfileFindFirst.mockResolvedValue({ status: "pending" });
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

  it("refuses submission when an administrator changed the draft before its update", async () => {
    mockAppFindFirst.mockResolvedValue({ id: "draft", status: "draft" });
    mockUpdateReturning.mockResolvedValueOnce([]);
    const response = await POST(makePostRequest(validApplication));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "Cannot modify a submitted application" });
    expect(mockProfileSet).not.toHaveBeenCalledWith({ status: "pending" });
  });

  it("resolves referral codes through findEligibleReferrerByCode and stores referredByUserId", async () => {
    const res = await POST(makePostRequest(validApplication));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.applicationId).toBe("app-new");

    expect(mockFindEligibleReferrerByCode).toHaveBeenCalledWith("org-1", "FRIEND42", expect.any(Object));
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

describe("application submission transition boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMemberAuth();
    mockAppFindFirst.mockReset().mockResolvedValue(null);
    mockProfileFindFirst.mockReset().mockResolvedValue({ status: "registered" });
    mockInsertReturning.mockReset().mockResolvedValue([{ id: "app-new" }]);
    mockFindEligibleReferrerByCode.mockReset().mockResolvedValue(null);
  });
  it.each(["active", "rejected", "approved"])(
    "rejects %s before saving profile or application data",
    async (status) => {
      mockProfileFindFirst.mockResolvedValue({ status });
      const result = await POST(makePostRequest(validApplication));
      expect(result.status).toBe(400);
      expect(mockProfileSet).not.toHaveBeenCalled();
      expect(mockInsertValues).not.toHaveBeenCalled();
    },
  );
  it("ignores caller-supplied status, role, userId and orgId", async () => {
    const result = await POST(
      makePostRequest({ ...validApplication, userId: "victim", orgId: "other", status: "active", role: "super_admin" }),
    );
    expect(result.status).toBe(200);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1", orgId: "org-1", status: "pending" }),
    );
    expect(mockProfileSet).toHaveBeenCalledWith({ status: "pending" });
    expect(mockTransaction).toHaveBeenCalledOnce();
    expect(mockProfileSet).not.toHaveBeenCalledWith(expect.objectContaining({ role: "super_admin" }));
  });
});

it("does not overwrite a draft when the member transition is invalid", async () => {
  vi.clearAllMocks();
  mockMemberAuth();
  mockAppFindFirst.mockResolvedValue({ id: "draft", status: "draft" });
  mockProfileFindFirst.mockResolvedValue({ status: "active" });
  const result = await POST(makePostRequest(validApplication));
  expect(result.status).toBe(400);
  expect(mockProfileSet).not.toHaveBeenCalled();
  expect(mockInsertValues).not.toHaveBeenCalled();
});

it("keeps referral lookup on the submission transaction's connection", async () => {
  vi.clearAllMocks();
  mockMemberAuth();
  mockAppFindFirst.mockResolvedValue(null);
  mockProfileFindFirst.mockResolvedValue({ status: "registered" });
  mockFindEligibleReferrerByCode.mockResolvedValue({ id: "ref" });
  await POST(makePostRequest(validApplication));
  expect(mockFindEligibleReferrerByCode.mock.calls[0]?.[2]).toBe(mockTransaction.mock.calls[0]?.[0]);
});

describe("draft submission serialization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMemberAuth();
    mockProfileFindFirst
      .mockReset()
      .mockResolvedValue({ status: "registered", firstName: "River", lastName: "Camper" });
    mockAppFindFirst.mockReset().mockResolvedValue(null);
    mockInsertReturning.mockReset().mockResolvedValue([{ id: "draft-new" }]);
  });
  it("locks before checking submitted state and refuses every draft write after submission", async () => {
    mockAppFindFirst.mockResolvedValue({ id: "submitted", status: "pending" });
    const response = await PATCH(makePostRequest({ draftStep: 2, firstName: "Changed" }));
    expect(response.status).toBe(400);
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockProfileFindFirst.mock.invocationCallOrder[0]).toBeLessThan(mockAppFindFirst.mock.invocationCallOrder[0]);
    expect(mockProfileSet).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
  it("writes partial profile and draft data together under the submission lock", async () => {
    const response = await PATCH(makePostRequest({ draftStep: 2, firstName: "River", lastName: "Updated" }));
    expect(response.status).toBe(200);
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockProfileFindFirst.mock.invocationCallOrder[0]).toBeLessThan(mockAppFindFirst.mock.invocationCallOrder[0]);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", userId: "user-1", status: "draft" }),
    );
  });
});
