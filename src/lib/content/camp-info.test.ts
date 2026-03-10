import { describe, expect, it } from "vitest";

import {
  DUES_TIERS,
  formatCurrency,
  getDuesTierById,
  getMinimumTierForTransport,
  getShiftExpectations,
  isTierAllowedForTransport,
} from "./camp-info";

describe("getMinimumTierForTransport", () => {
  it("returns supporter for burner_air", () => {
    expect(getMinimumTierForTransport("burner_air")).toBe("supporter");
  });

  it("returns supporter for private_plane", () => {
    expect(getMinimumTierForTransport("private_plane")).toBe("supporter");
  });

  it("returns null for personal_vehicle", () => {
    expect(getMinimumTierForTransport("personal_vehicle")).toBeNull();
  });

  it("returns null for null", () => {
    expect(getMinimumTierForTransport(null)).toBeNull();
  });

  it("returns null for undefined", () => {
    expect(getMinimumTierForTransport(undefined)).toBeNull();
  });
});

describe("isTierAllowedForTransport", () => {
  it("allows supporter for burner_air", () => {
    expect(isTierAllowedForTransport("supporter", "burner_air")).toBe(true);
  });

  it("allows patron for private_plane", () => {
    expect(isTierAllowedForTransport("patron", "private_plane")).toBe(true);
  });

  it("rejects base for burner_air", () => {
    expect(isTierAllowedForTransport("base", "burner_air")).toBe(false);
  });

  it("rejects standard for private_plane", () => {
    expect(isTierAllowedForTransport("standard", "private_plane")).toBe(false);
  });

  it("allows base for personal_vehicle (no restriction)", () => {
    expect(isTierAllowedForTransport("base", "personal_vehicle")).toBe(true);
  });

  it("allows base when transport_mode is null", () => {
    expect(isTierAllowedForTransport("base", null)).toBe(true);
  });
});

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
  it("returns tier for valid id", () => {
    const tier = getDuesTierById("base");
    expect(tier).toBeDefined();
    expect(tier?.name).toBe("Base");
    expect(tier?.amount).toBe(995);
  });

  it("returns undefined for unknown id", () => {
    expect(getDuesTierById("nonexistent")).toBeUndefined();
  });

  it("returns all defined tiers", () => {
    for (const tier of DUES_TIERS) {
      expect(getDuesTierById(tier.id)).toBeDefined();
    }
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
