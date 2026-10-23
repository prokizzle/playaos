import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  from: vi.fn(),
  logError: vi.fn(),
  backend: vi.fn(),
  canonicalAuth: vi.fn(),
}));
vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: mocks.auth,
  apiError: (error: string, status: number) => Response.json({ error }, { status }),
  apiSuccess: (data: unknown) => Response.json(data),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: mocks.backend }));
vi.mock("@/lib/playaos/api-request", () => ({ authenticatePlayaosApi: mocks.canonicalAuth }));
vi.mock("@/lib/errors/logger", () => ({ logError: mocks.logError }));

import { GET } from "./route";

const request = new Request("https://wafflecamp.com/api/member/pay-dues?userId=other&year=1999") as NextRequest;
const reads: Record<string, { data: unknown; error: unknown }> = {};
const filters: Array<[string, string, unknown]> = [];
beforeEach(() => {
  vi.resetAllMocks();
  mocks.backend.mockReturnValue("legacy");
  filters.length = 0;
  reads.member_dues_status = { data: { has_paid_base_dues: true }, error: null };
  reads.profiles = { data: { selected_dues_tier: "supporter" }, error: null };
  reads.member_camp_years = { data: { transport_mode: "rv" }, error: null };
  reads.givebutter_widgets = {
    data: [
      {
        id: "widget",
        category: "dues",
        tier_key: "supporter",
        widget_id: "gb",
        label: "Supporter",
        is_active: true,
        year: new Date().getFullYear(),
      },
    ],
    error: null,
  };
  reads.scholarships = { data: { promo_code: "self-only", discount_amount: 50 }, error: null };
  mocks.from.mockImplementation((table: string) => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn((key: string, value: unknown) => {
        filters.push([table, key, value]);
        return chain;
      }),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn(() => Promise.resolve(reads[table])),
      // biome-ignore lint/suspicious/noThenProperty: PostgREST query mock intentionally implements PromiseLike.
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(reads[table]).then(resolve),
    };
    return chain;
  });
  mocks.auth.mockResolvedValue({ user: { id: "self" }, supabase: { from: mocks.from }, error: null });
});
describe("pay dues self aggregate", () => {
  it("uses authenticated identity and server year, preserving real finance data", async () => {
    const response = await GET(request);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      year: new Date().getFullYear(),
      hasPaidBaseDues: true,
      selectedDuesTier: "supporter",
      transportMode: "rv",
      scholarship: { promoCode: "self-only", discountAmount: 50 },
    });
    expect(filters).toContainEqual(["profiles", "id", "self"]);
    expect(filters).toContainEqual(["scholarships", "user_id", "self"]);
    expect(filters).toContainEqual(["member_camp_years", "year", new Date().getFullYear()]);
  });
  it("rejects unauthenticated reads before database access", async () => {
    mocks.auth.mockResolvedValue({ user: null, error: "Unauthorized" });
    expect((await GET(request)).status).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it.each([
    "member_dues_status",
    "profiles",
    "member_camp_years",
    "givebutter_widgets",
    "scholarships",
  ])("does not report successful defaults when %s fails", async (table) => {
    reads[table] = { data: null, error: new Error("read failed") };
    expect((await GET(request)).status).toBe(500);
  });
});

it("authenticates canonical dues handoff and never falls back to legacy finance", async () => {
  mocks.backend.mockReturnValue("playaos");
  mocks.canonicalAuth.mockResolvedValue({ member: { id: "canonical-profile" } });
  const response = await GET(request);
  expect(response.status).toBe(410);
  expect(await response.json()).toMatchObject({ code: "LEGACY_MOBILE_HOST_REQUIRED" });
  expect(mocks.auth).not.toHaveBeenCalled();
  expect(mocks.from).not.toHaveBeenCalled();
  mocks.canonicalAuth.mockResolvedValue(Response.json({ error: "Unauthorized" }, { status: 401 }));
  expect((await GET(request)).status).toBe(401);
});

it("returns only the current-year scholarship even when a different year's assignment is newer", async () => {
  const year = new Date().getFullYear();
  const rows = [
    { user_id: "self", year: year - 1, status: "assigned", promo_code: "wrong-year", discount_amount: 999 },
    { user_id: "self", year, status: "assigned", promo_code: "current-year", discount_amount: 50 },
  ];
  const originalFrom = mocks.from.getMockImplementation();
  const where = new Map<string, unknown>();
  const scholarshipQuery = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn((key: string, value: unknown) => {
      where.set(key, value);
      return scholarshipQuery;
    }),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn(() => ({
      data: rows.find((row) => [...where].every(([key, value]) => row[key as keyof typeof row] === value)) ?? null,
      error: null,
    })),
  };
  mocks.from.mockImplementation((table: string) =>
    table === "scholarships" ? scholarshipQuery : originalFrom?.(table),
  );
  expect(await (await GET(request)).json()).toMatchObject({
    scholarship: { promoCode: "current-year", discountAmount: 50 },
  });
  expect(scholarshipQuery.eq).toHaveBeenCalledWith("user_id", "self");
  expect(scholarshipQuery.eq).toHaveBeenCalledWith("year", year);
  rows.splice(1, 1);
  expect(await (await GET(request)).json()).toMatchObject({ scholarship: null });
});
