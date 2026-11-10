import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const chain = { from: vi.fn(), innerJoin: vi.fn(), where: vi.fn(), limit: vi.fn() };
  return { chain, select: vi.fn(() => chain) };
});
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: m.select } }));

const { resolveScholarshipTierMapping, scholarshipScopeKey } = await import("./tier-mapping");

const whereSql = () => new PgDialect().sqlToQuery(m.chain.where.mock.calls[0]?.[0]);

beforeEach(() => {
  vi.clearAllMocks();
  m.chain.from.mockReturnValue(m.chain);
  m.chain.innerJoin.mockReturnValue(m.chain);
  m.chain.where.mockReturnValue(m.chain);
  m.chain.limit.mockResolvedValue([]);
});

describe("resolveScholarshipTierMapping (playa-0i3qp.11.4.12)", () => {
  it("reads an event's own Base Dues tier, never a same-year annual one", async () => {
    m.chain.limit.mockResolvedValue([{ feeTierId: "tier-e", campaignId: "camp-e", itemId: "17" }]);

    await expect(resolveScholarshipTierMapping("org", { eventId: "event-1" })).resolves.toEqual({
      feeTierId: "tier-e",
      campaignId: "camp-e",
      itemId: "17",
    });
    const where = whereSql();
    expect(where.sql).toContain('"fee_tiers"."event_id" = ');
    expect(where.sql).not.toContain('"fee_tiers"."year"');
    expect(where.params).toEqual(expect.arrayContaining(["org", "event-1", "base_dues"]));
  });

  it("reads only the year's annual tier, so an event's mapping alone resolves to nothing", async () => {
    // The only mapping is an event's: the annual filter excludes it, and no other mapping stands in.
    await expect(resolveScholarshipTierMapping("org", { year: 2030 })).resolves.toBeNull();
    const where = whereSql();
    expect(where.sql).toContain('"fee_tiers"."year" = ');
    expect(where.sql).toContain('"fee_tiers"."event_id" is null');
    expect(where.params).toEqual(expect.arrayContaining(["org", 2030, "base_dues"]));
    expect(m.select).toHaveBeenCalledTimes(1);
  });

  it("keys scopes by kind", () => {
    expect(scholarshipScopeKey({ eventId: "e1" })).toBe("event:e1");
    expect(scholarshipScopeKey({ year: 2030 })).toBe("year:2030");
  });
});
