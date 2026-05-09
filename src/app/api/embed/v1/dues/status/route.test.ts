import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/drizzle", () => ({
  db: { query: { memberDuesStatus: { findFirst: vi.fn() } } },
}));
vi.mock("@/lib/embed/auth", () => ({ authenticateEmbedRequest: vi.fn() }));

const { db } = await import("@/lib/drizzle");
const { authenticateEmbedRequest } = await import("@/lib/embed/auth");
const { GET } = await import("./route");

import type { NextRequest } from "next/server";

const mockFindFirst = vi.mocked(db.query.memberDuesStatus.findFirst);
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
  });

  it("returns paid status for a member who has paid", async () => {
    const row = { hasPaidBaseDues: true, hasPaidRvDues: false, totalPaid: "100.00", year: 2025 };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockFindFirst.mockResolvedValue(row as any);
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { paid: boolean; totalPaid: number; year: number };
    expect(body.paid).toBe(true);
    expect(body.totalPaid).toBe(100);
    expect(body.year).toBe(new Date().getFullYear());
  });

  it("returns paid: false when no dues record exists", async () => {
    mockFindFirst.mockResolvedValue(undefined);
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { paid: boolean; totalPaid: number };
    expect(body.paid).toBe(false);
    expect(body.totalPaid).toBe(0);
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
    mockFindFirst.mockResolvedValue(undefined);
    const res = await GET(makeRequest());
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });
});
