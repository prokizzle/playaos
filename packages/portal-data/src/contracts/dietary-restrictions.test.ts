import { describe, expect, it } from "vitest";

import { normalizeDietaryRestrictions } from "./dietary-restrictions";

describe("normalizeDietaryRestrictions (playa-0i3qp.11.47)", () => {
  it("keeps 'none' in any case or padding as the single canonical \"None\"", () => {
    expect(normalizeDietaryRestrictions(["none"])).toEqual(["None"]);
    expect(normalizeDietaryRestrictions(["None", " NONE ", "none", "  ", ""])).toEqual(["None"]);
  });

  it("drops 'none' when the member also lists a real restriction, in any order", () => {
    expect(normalizeDietaryRestrictions(["None", "Peanuts"])).toEqual(["Peanuts"]);
    expect(normalizeDietaryRestrictions(["Peanuts", " none "])).toEqual(["Peanuts"]);
  });

  it("trims real restrictions and keeps the first spelling of a case-insensitive duplicate", () => {
    expect(normalizeDietaryRestrictions([" None ", "NONE", "  ", "Peanuts ", "peanuts", " Shellfish"])).toEqual([
      "Peanuts",
      "Shellfish",
    ]);
  });

  it("returns no answer for only blanks", () => {
    expect(normalizeDietaryRestrictions(["  ", ""])).toEqual([]);
    expect(normalizeDietaryRestrictions([])).toEqual([]);
  });

  it("keeps a value that only contains 'none'", () => {
    expect(normalizeDietaryRestrictions(["none of the above: nightshades"])).toEqual([
      "none of the above: nightshades",
    ]);
  });

  it("does not mutate its input", () => {
    const input = [" Vegan "];
    normalizeDietaryRestrictions(input);
    expect(input).toEqual([" Vegan "]);
  });
});
