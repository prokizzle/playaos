import { describe, expect, it } from "vitest";

import {
  CAMP_BUDGET_INFO,
  DUES_INFO,
  getCampBudgetBaseContributionGap,
  getCampBudgetCostPerMember,
  getCampBudgetTotal,
  getMinimumTierForTransport,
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

describe("camp budget transparency helpers", () => {
  it("keeps the displayed total derived from category line items", () => {
    expect(getCampBudgetTotal()).toBe(90_900);
  });

  it("calculates the per-member anchor from total budget and expected member count", () => {
    expect(getCampBudgetCostPerMember()).toBe(2_020);
  });

  it("throws when expectedMemberCount is not positive", () => {
    const original = CAMP_BUDGET_INFO.expectedMemberCount;
    (CAMP_BUDGET_INFO as { expectedMemberCount: number }).expectedMemberCount = 0;
    expect(() => getCampBudgetCostPerMember()).toThrow("expectedMemberCount must be greater than 0");
    (CAMP_BUDGET_INFO as { expectedMemberCount: number }).expectedMemberCount = original;
  });

  it("calculates the shortfall if everyone only paid the base contribution", () => {
    expect(getCampBudgetBaseContributionGap()).toBe(46_125);
  });

  it("uses the current base contribution as the gap threshold", () => {
    expect(CAMP_BUDGET_INFO.baseContributionAmount).toBe(DUES_INFO.minAmount);
  });
});
