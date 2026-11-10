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

const mockGetGateStatuses = vi.fn();
vi.mock("@/lib/gates/server", () => ({
  getGateStatuses: (...args: unknown[]) => mockGetGateStatuses(...args),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { GET } = await import("./route");

function makeRequest(): NextRequest {
  return new Request("http://localhost/api/member/gates", {
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

const mockGateStatuses = {
  active: {
    gate: "active",
    status: "locked",
    requirements: [{ id: "dues", label: "Pay dues", status: "incomplete", actionUrl: "/pay", actionLabel: "Pay now" }],
    message: "Complete requirements to become active",
  },
  shift: {
    gate: "shift",
    status: "unlocked",
    requirements: [],
    message: null,
  },
  shelter: {
    gate: "shelter",
    status: "locked",
    requirements: [{ id: "active", label: "Be active", status: "incomplete" }],
    message: "Must be active first",
  },
  overallReadiness: false,
};

function mockAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "user-1" } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: {} as any,
    error: null,
  });
}

describe("GET /api/member/gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetGateStatuses.mockResolvedValue(mockGateStatuses);
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing authorization header",
    });
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("returns gate statuses on success", async () => {
    mockAuth();
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    expect(mockGetGateStatuses).toHaveBeenCalledTimes(1);
    const body = await res.json();
    expect(body.active.gate).toBe("active");
    expect(body.active.status).toBe("locked");
    expect(body.active.requirements).toHaveLength(1);
    expect(body.active.requirements[0].id).toBe("dues");
    expect(body.active.requirements[0].actionUrl).toBe("/pay");
    expect(body.shift.status).toBe("unlocked");
    expect(body.shift.requirements).toHaveLength(0);
    expect(body.overallReadiness).toBe(false);
  });

  it("passes camelCase requirement fields through correctly", async () => {
    mockAuth();
    const res = await GET(makeRequest());
    const body = await res.json();
    const req = body.active.requirements[0];
    expect(req.actionUrl).toBe("/pay");
    expect(req.actionLabel).toBe("Pay now");
    // snake_case keys must not appear in response
    expect(req.action_url).toBeUndefined();
    expect(req.action_label).toBeUndefined();
  });

  it("returns 500 when getGateStatuses throws", async () => {
    mockAuth();
    mockGetGateStatuses.mockRejectedValueOnce(new Error("DB error"));
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to fetch gate statuses" });
  });
});
