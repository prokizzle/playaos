import { describe, expect, it } from "vitest";

import { categoryLabel, isMarketplaceCategory, MARKETPLACE_CATEGORIES } from "./categories";

describe("marketplace categories", () => {
  it("exposes all 10 listing categories", () => {
    expect(MARKETPLACE_CATEGORIES).toHaveLength(10);
  });

  it("maps category values to human labels", () => {
    expect(categoryLabel("for_sale")).toBe("For Sale");
    expect(categoryLabel("lost_found")).toBe("Lost & Found");
    expect(categoryLabel("missed_connections")).toBe("Missed Connections");
  });

  it("falls back to the raw value for an unknown category", () => {
    expect(categoryLabel("nope")).toBe("nope");
  });

  it("isMarketplaceCategory narrows known values and rejects others", () => {
    expect(isMarketplaceCategory("for_sale")).toBe(true);
    expect(isMarketplaceCategory("nope")).toBe(false);
    expect(isMarketplaceCategory(undefined)).toBe(false);
  });
});
