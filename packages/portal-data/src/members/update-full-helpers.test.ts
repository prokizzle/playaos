import { describe, expect, it } from "vitest";

import { getCurrentCampYear, hasCampYearFieldUpdates } from "./update-full-helpers";

describe("hasCampYearFieldUpdates", () => {
  it("returns false when camp-year fields are missing or empty", () => {
    expect(hasCampYearFieldUpdates(undefined)).toBe(false);
    expect(hasCampYearFieldUpdates({})).toBe(false);
  });

  it("returns true when at least one camp-year field is present", () => {
    expect(hasCampYearFieldUpdates({ arrivalDate: null })).toBe(true);
  });
});

describe("getCurrentCampYear", () => {
  it("returns the year from the provided date", () => {
    expect(getCurrentCampYear(new Date("2026-06-13T00:00:00.000Z"))).toBe(2026);
  });
});
