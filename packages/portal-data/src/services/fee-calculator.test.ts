import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  tier: vi.fn(),
  window: vi.fn(),
  discount: vi.fn(),
  event: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      feeTiers: { findFirst: m.tier },
      pricingWindows: { findFirst: m.window },
      discountCodes: { findFirst: m.discount },
      events: { findFirst: m.event },
    },
  },
}));
vi.mock("@playa-os/portal-infra/errors/errors", () => ({
  ValidationError: class ValidationError extends Error {},
}));

import { calculateMemberFees, FEE_TIER_NOT_FOUND, isFeeTierNotFoundError } from "./fee-calculator";

const ORG_ID = "org-1";
const EVENT_A = "evt-a";

function tierWhere() {
  return new PgDialect().sqlToQuery(m.tier.mock.calls[0][0].where);
}

beforeEach(() => {
  m.tier.mockReset().mockResolvedValue({ id: "tier-30", displayName: "RV 30A", amount: "150" });
  m.window.mockReset().mockResolvedValue(undefined);
  m.discount.mockReset().mockResolvedValue(undefined);
  m.event.mockReset().mockResolvedValue({ name: "Burn 2026" });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("calculateMemberFees", () => {
  it("reads every lookup on a caller's transaction client, never the global client (playa-0i3qp.11.2.33)", async () => {
    // Arrange: a missing tier so the event-name lookup runs too.
    const tx = {
      query: {
        feeTiers: { findFirst: vi.fn().mockResolvedValue(undefined) },
        pricingWindows: { findFirst: vi.fn() },
        discountCodes: { findFirst: vi.fn() },
        events: { findFirst: vi.fn().mockResolvedValue({ name: "Burn 2026" }) },
      },
    };
    const client = tx as unknown as NonNullable<Parameters<typeof calculateMemberFees>[5]["client"]>;

    // Act
    const error = await calculateMemberFees("user-1", "rv", 30, null, undefined, {
      orgId: ORG_ID,
      scope: { year: 2026, eventId: EVENT_A },
      client,
    }).catch((e: unknown) => e);

    // Assert
    expect(isFeeTierNotFoundError(error)).toBe(true);
    expect(tx.query.feeTiers.findFirst).toHaveBeenCalledOnce();
    expect(tx.query.events.findFirst).toHaveBeenCalledOnce();
    expect(m.tier).not.toHaveBeenCalled();
    expect(m.event).not.toHaveBeenCalled();
  });

  it("reads the pricing window and discount on the caller's client too", async () => {
    // Arrange
    const tx = {
      query: {
        feeTiers: { findFirst: vi.fn().mockResolvedValue({ id: "tier-30", displayName: "RV 30A", amount: "150" }) },
        pricingWindows: { findFirst: vi.fn().mockResolvedValue(undefined) },
        discountCodes: { findFirst: vi.fn().mockResolvedValue(undefined) },
        events: { findFirst: vi.fn() },
      },
    };
    const client = tx as unknown as NonNullable<Parameters<typeof calculateMemberFees>[5]["client"]>;

    // Act
    await calculateMemberFees("user-1", "rv", 30, "SAVE10", undefined, {
      orgId: ORG_ID,
      scope: { year: 2026 },
      client,
    });

    // Assert
    expect(tx.query.pricingWindows.findFirst).toHaveBeenCalledOnce();
    expect(tx.query.discountCodes.findFirst).toHaveBeenCalledOnce();
    expect(m.window).not.toHaveBeenCalled();
    expect(m.discount).not.toHaveBeenCalled();
  });

  it("selects an event tier by event_id with no year predicate", async () => {
    // Act
    const fees = await calculateMemberFees("user-1", "rv", 30, null, undefined, {
      orgId: ORG_ID,
      scope: { year: 2026, eventId: EVENT_A },
    });

    // Assert
    expect(fees).toMatchObject({ feeTierId: "tier-30", baseAmount: 150, finalAmount: 150 });
    const where = tierWhere();
    expect(where.params).toEqual(expect.arrayContaining(["rv_30amp", EVENT_A, ORG_ID]));
    expect(where.params).not.toContain(2026);
    expect(where.sql).not.toContain('"event_id" is null');
  });

  it("selects an annual tier with event_id IS NULL and the scope year, so an event tier carrying the year never matches", async () => {
    // Arrange: the clock says 2031; the scope says 2026.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));

    // Act
    await calculateMemberFees("user-1", "rv", 50, null, undefined, { orgId: ORG_ID, scope: { year: 2026 } });

    // Assert
    const where = tierWhere();
    expect(where.sql).toContain('"fee_tiers"."event_id" is null');
    expect(where.params).toEqual(expect.arrayContaining(["rv_50amp", 2026, ORG_ID]));
    expect(where.params).not.toContain(2031);
  });

  it("throws a fee_tier_not_found error naming the tier and the event when the event has no tier", async () => {
    // Arrange
    m.tier.mockResolvedValue(undefined);

    // Act
    const error = await calculateMemberFees("user-1", "rv", 50, null, undefined, {
      orgId: ORG_ID,
      scope: { year: 2026, eventId: EVENT_A },
    }).catch((e: unknown) => e);

    // Assert
    expect(isFeeTierNotFoundError(error)).toBe(true);
    expect(error).toMatchObject({ code: FEE_TIER_NOT_FOUND, tierName: "rv_50amp" });
    expect((error as Error).message).toContain('"rv_50amp"');
    expect((error as Error).message).toContain("RV 50 amp add-on");
    expect((error as Error).message).toContain("Burn 2026");
    const eventWhere = new PgDialect().sqlToQuery(m.event.mock.calls[0][0].where);
    expect(eventWhere.params).toEqual(expect.arrayContaining([EVENT_A, ORG_ID]));
  });

  it("names the camp year when an annual tier is missing", async () => {
    // Arrange
    m.tier.mockResolvedValue(undefined);

    // Act
    const error = await calculateMemberFees("user-1", "trailer", 30, null, undefined, {
      orgId: ORG_ID,
      scope: { year: 2026 },
    }).catch((e: unknown) => e);

    // Assert
    expect(isFeeTierNotFoundError(error)).toBe(true);
    expect((error as Error).message).toContain("the 2026 camp year");
    expect(m.event).not.toHaveBeenCalled();
  });

  it("refuses a discount code on an event scope before any lookup", async () => {
    // Act
    const result = calculateMemberFees("user-1", "rv", 30, "SAVE10", undefined, {
      orgId: ORG_ID,
      scope: { year: null, eventId: EVENT_A },
    });

    // Assert
    await expect(result).rejects.toThrow("Event discounts are applied separately");
    expect(m.tier).not.toHaveBeenCalled();
  });

  it("looks up an annual discount code in the scope year", async () => {
    // Arrange
    m.discount.mockResolvedValue(undefined);

    // Act
    await calculateMemberFees("user-1", "rv", 30, "save10", undefined, { orgId: ORG_ID, scope: { year: 2026 } });

    // Assert
    const where = new PgDialect().sqlToQuery(m.discount.mock.calls[0][0].where);
    expect(where.params).toEqual(expect.arrayContaining(["SAVE10", 2026, ORG_ID]));
  });

  it("legacy unscoped call (api/member/shelter only) still reads the clock year's annual tier", async () => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-03-01T12:00:00Z"));

    // Act
    await calculateMemberFees("user-1", "rv", 30, null, undefined, { orgId: ORG_ID });

    // Assert
    const where = tierWhere();
    expect(where.params).toContain(2031);
    expect(where.sql).toContain('"fee_tiers"."event_id" is null');
  });
});
