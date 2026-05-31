import { describe, expect, it } from "vitest";

import { type DuesTierInfo, formatCurrency, getDuesTierById, getShiftExpectations } from "./camp-info";

const TIERS: DuesTierInfo[] = [
  { id: "base", name: "Base", amount: 100, guideline: "", description: "" },
  { id: "standard", name: "Standard", amount: 200, guideline: "", description: "" },
  { id: "supporter", name: "Supporter", amount: 500, guideline: "", description: "" },
  { id: "patron", name: "Patron", amount: 1000, guideline: "", description: "" },
];

describe("getShiftExpectations", () => {
  it("includes kitchen shifts when offersMeals is true", () => {
    const result = getShiftExpectations(true);
    const names = result.requirements.map((r) => r.name);
    expect(names).toContain("Kitchen Shift");
    expect(names).toContain("Dinner Shift");
  });

  it("excludes kitchen shifts when offersMeals is false", () => {
    const result = getShiftExpectations(false);
    const names = result.requirements.map((r) => r.name);
    expect(names).not.toContain("Kitchen Shift");
    expect(names).not.toContain("Dinner Shift");
    expect(names).toContain("Camp Games");
    expect(names).toContain("Strike");
  });

  it("always includes summary and additionalWays", () => {
    const result = getShiftExpectations(false);
    expect(result.summary).toBeTruthy();
    expect(result.additionalWays.length).toBeGreaterThan(0);
  });
});

describe("getDuesTierById", () => {
  it("returns tier for valid id from supplied list", () => {
    const tier = getDuesTierById("base", TIERS);
    expect(tier).toBeDefined();
    expect(tier?.name).toBe("Base");
    expect(tier?.amount).toBe(100);
  });

  it("returns undefined for unknown id", () => {
    expect(getDuesTierById("nonexistent", TIERS)).toBeUndefined();
  });

  it("returns undefined when supplied list is empty", () => {
    expect(getDuesTierById("base", [])).toBeUndefined();
  });
});

describe("formatCurrency", () => {
  it("formats amount as USD with no decimals", () => {
    expect(formatCurrency(995)).toBe("$995");
  });

  it("formats zero", () => {
    expect(formatCurrency(0)).toBe("$0");
  });

  it("formats large amounts with comma separators", () => {
    expect(formatCurrency(3747)).toBe("$3,747");
  });
});
