import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockLimit, mockWhere, mockFrom, mockSelect } = vi.hoisted(() => {
  const mockLimit = vi.fn();
  const mockWhere = vi.fn().mockReturnValue({ limit: mockLimit });
  const mockFrom = vi.fn().mockReturnValue({ where: mockWhere });
  const mockSelect = vi.fn().mockReturnValue({ from: mockFrom });
  return { mockLimit, mockWhere, mockFrom, mockSelect };
});

vi.mock("@/lib/drizzle", () => ({
  db: { select: mockSelect },
}));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({ authenticateEmbedRequest: vi.fn() }));

const { authenticateEmbedRequest } = await import("@playa-os/portal-infra/embed/auth");
const { GET } = await import("./route");

import type { NextRequest } from "next/server";

const mockAuth = vi.mocked(authenticateEmbedRequest);

const AUTHED = { orgId: "org-1", profileId: "profile-1", error: null };

function makeRequest() {
  return new Request("https://app.playaos.app/api/embed/v1/dues/status", {
    headers: { "x-camp-key": "pk_live_abc", authorization: "Bearer tok" },
  }) as unknown as NextRequest;
}

describe("GET /api/embed/v1/dues/status", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue(AUTHED);
    // Re-wire the chain after resetAllMocks clears return values.
    mockSelect.mockReturnValue({ from: mockFrom });
    mockFrom.mockReturnValue({ where: mockWhere });
    mockWhere.mockReturnValue({ limit: mockLimit });
  });

  it("returns paid status for a member who has paid", async () => {
    const row = { hasPaidBaseDues: true, hasPaidRvDues: false, totalPaid: "100.00", year: 2025 };
    mockLimit.mockResolvedValue([row]);
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { paid: boolean; totalPaid: number; year: number };
    expect(body.paid).toBe(true);
    expect(body.totalPaid).toBe(100);
    expect(body.year).toBe(new Date().getFullYear());
  });

  it("returns paid: false when no dues record exists", async () => {
    mockLimit.mockResolvedValue([]);
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { paid: boolean; totalPaid: number };
    expect(body.paid).toBe(false);
    expect(body.totalPaid).toBe(0);
  });

  it("returns 500 when the dues status query fails", async () => {
    mockLimit.mockRejectedValue(new Error("dues status query failed"));
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("Internal server error");
  });

  it("returns 401 when auth fails", async () => {
    mockAuth.mockResolvedValue({ orgId: null, profileId: null, error: "Invalid camp key", status: 401 });
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns 429 when rate limited", async () => {
    mockAuth.mockResolvedValue({ orgId: null, profileId: null, error: "Too many requests", status: 429 });
    const res = await GET(makeRequest());
    expect(res.status).toBe(429);
  });

  it("includes CORS headers", async () => {
    mockLimit.mockResolvedValue([]);
    const res = await GET(makeRequest());
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });
});
