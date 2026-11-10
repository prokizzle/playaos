import type { DuesStatus } from "@playaos/api-client";
import { describe, expect, it } from "vitest";

import { duesScopeParams, selectDuesRow } from "./dues-scope";

const row = (overrides: Partial<DuesStatus>): DuesStatus =>
  ({
    userId: "m1",
    year: 2026,
    paymentStatus: "unpaid",
    amountOwed: "100",
    amountPaid: "0",
    balance: "100",
    ...overrides,
  }) as DuesStatus;

describe("dues scope (playa-0i3qp.11.10)", () => {
  it("sends only the scope's own parameter", () => {
    expect(duesScopeParams({ eventId: "e1" })).toEqual({ eventId: "e1" });
    expect(duesScopeParams({ year: 2026 })).toEqual({ year: 2026 });
    // An undated event needs a year label, which rides along with the eventId.
    expect(duesScopeParams({ eventId: "e1", year: 2026 })).toEqual({ eventId: "e1", year: 2026 });
  });

  it("selects the row for the event, never a same-year sibling", () => {
    const burn = row({ eventId: "burn", paymentStatus: "paid" });
    const spring = row({ eventId: "spring" });
    expect(selectDuesRow([burn, spring], { eventId: "spring" })).toBe(spring);
    expect(selectDuesRow([burn, spring], { eventId: "burn" })).toBe(burn);
    expect(selectDuesRow([burn, spring], { eventId: "other" })).toBeNull();
    // The year label never widens an event scope to another row in that year.
    expect(selectDuesRow([burn, spring], { eventId: "spring", year: 2026 })).toBe(spring);
    expect(selectDuesRow([row({ eventId: null })], { eventId: "spring", year: 2026 })).toBeNull();
  });

  it("selects a year's annual row only, ignoring events in that year", () => {
    const annual = row({ eventId: null });
    const event = row({ eventId: "burn" });
    expect(selectDuesRow([event, annual], { year: 2026 })).toBe(annual);
    expect(selectDuesRow([event], { year: 2026 })).toBeNull();
    expect(selectDuesRow([row({})], { year: 2025 })).toBeNull();
    expect(selectDuesRow(undefined, { year: 2026 })).toBeNull();
  });
});
