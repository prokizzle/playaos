import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/drizzle", () => ({
  db: { query: { feeTiers: { findMany: vi.fn() } } },
}));
vi.mock("@playa-os/portal-infra/embed/camp-key", () => ({ resolveCampKey: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/rate-limit", () => ({ checkEmbedRateLimit: vi.fn() }));

const { db } = await import("@/lib/drizzle");
const { resolveCampKey } = await import("@playa-os/portal-infra/embed/camp-key");
const { checkEmbedRateLimit } = await import("@playa-os/portal-infra/embed/rate-limit");
const { GET } = await import("./route");

import type { NextRequest } from "next/server";

const mockFindMany = vi.mocked(db.query.feeTiers.findMany);
const mockResolveCampKey = vi.mocked(resolveCampKey);
const mockRateLimit = vi.mocked(checkEmbedRateLimit);

const TIERS_DB = [
  { name: "base_dues", displayName: "Base", amount: "100.00", description: "Standard", guideline: "" },
  { name: "supporter_dues", displayName: "Supporter", amount: "200.00", description: "Supporter", guideline: "" },
  { name: "rv_30amp", displayName: "RV 30A", amount: "50.00", description: "RV", guideline: "" },
];

function makeRequest(query = "camp_key=pk_live_abc") {
  return new Request(`https://app.playaos.app/api/embed/v1/dues/tiers?${query}`) as unknown as NextRequest;
}

describe("GET /api/embed/v1/dues/tiers", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockRateLimit.mockReturnValue(true);
    mockResolveCampKey.mockResolvedValue("org-1");
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockFindMany.mockResolvedValue(TIERS_DB as any);
  });

  it("returns tiers without RV add-ons for valid camp key", async () => {
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { tiers: { id: string }[]; year: number };
    expect(body.tiers).toHaveLength(2);
    expect(body.tiers.map((t) => t.id)).not.toContain("rv_30amp");
  });

  it("returns 400 when camp_key query param is missing", async () => {
    const res = await GET(makeRequest(""));
    expect(res.status).toBe(400);
  });

  it("returns 429 when rate limit exceeded — rate limiter receives orgId", async () => {
    mockRateLimit.mockReturnValue(false);
    const res = await GET(makeRequest());
    expect(res.status).toBe(429);
    expect(mockRateLimit).toHaveBeenCalledWith("org-1");
  });

  it("returns 401 for invalid camp key — rate limit is not checked", async () => {
    mockResolveCampKey.mockResolvedValue(null);
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
    expect(mockRateLimit).not.toHaveBeenCalled();
  });

  it("includes CORS headers on success", async () => {
    const res = await GET(makeRequest());
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("coerces amount to number and includes year", async () => {
    const res = await GET(makeRequest());
    const body = (await res.json()) as { tiers: { amount: unknown }[]; year: number };
    expect(typeof body.tiers[0].amount).toBe("number");
    expect(body.year).toBe(new Date().getFullYear());
  });

  it("accepts camp key from X-Camp-Key header", async () => {
    const req = new Request("https://app.playaos.app/api/embed/v1/dues/tiers", {
      headers: { "x-camp-key": "pk_live_abc" },
    }) as unknown as NextRequest;
    const res = await GET(req);
    expect(res.status).toBe(200);
  });
});
