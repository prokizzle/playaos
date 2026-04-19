import { describe, expect, it } from "vitest";

import { hasFutureDate } from "./has-future-date";

const NOW = new Date("2026-06-15T12:00:00Z");

describe("hasFutureDate", () => {
  it("returns false for empty date options", () => {
    expect(hasFutureDate([], NOW)).toBe(false);
  });

  it("returns false when all dates are in the past", () => {
    const options = [{ startsAt: "2026-06-01T10:00:00Z" }, { startsAt: "2026-06-10T10:00:00Z" }];
    expect(hasFutureDate(options, NOW)).toBe(false);
  });

  it("returns true when all dates are in the future", () => {
    const options = [{ startsAt: "2026-06-20T10:00:00Z" }, { startsAt: "2026-07-01T10:00:00Z" }];
    expect(hasFutureDate(options, NOW)).toBe(true);
  });

  it("returns true when mixed past and future dates", () => {
    const options = [{ startsAt: "2026-06-01T10:00:00Z" }, { startsAt: "2026-06-20T10:00:00Z" }];
    expect(hasFutureDate(options, NOW)).toBe(true);
  });

  it("returns true when a date equals now (boundary)", () => {
    const options = [{ startsAt: "2026-06-15T12:00:00Z" }];
    expect(hasFutureDate(options, NOW)).toBe(true);
  });
});
