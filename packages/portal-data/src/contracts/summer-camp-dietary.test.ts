import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  aggregateAllergies,
  aggregateDietaryRestrictions,
  assertValidDietaryRestriction,
  assertValidFoodAllergy,
  DIETARY_RESTRICTIONS,
  FOOD_ALLERGIES,
  getMealDietaryConflicts,
  hasAllergies,
  hasSevereAllergies,
} from "./summer-camp";

describe("Dietary Restrictions & Allergies", () => {
  describe("assertValidDietaryRestriction", () => {
    it("accepts valid restrictions", () => {
      for (const restriction of DIETARY_RESTRICTIONS) {
        expect(() => assertValidDietaryRestriction(restriction)).not.toThrow();
      }
    });

    it("rejects invalid restriction", () => {
      expect(() => assertValidDietaryRestriction("keto")).toThrow(ContractError);
    });
  });

  describe("assertValidFoodAllergy", () => {
    it("accepts valid allergies", () => {
      for (const allergy of FOOD_ALLERGIES) {
        expect(() => assertValidFoodAllergy(allergy)).not.toThrow();
      }
    });

    it("rejects invalid allergy", () => {
      expect(() => assertValidFoodAllergy("chocolate")).toThrow(ContractError);
    });
  });

  describe("hasAllergies", () => {
    it("returns true for profiles with allergies", () => {
      const profile = {
        user_id: "user-1",
        dietary_restrictions: [],
        food_allergies: ["peanuts" as const],
        allergy_severity: "severe" as const,
        dietary_notes: null,
      };
      expect(hasAllergies(profile)).toBe(true);
    });

    it("returns false for profiles without allergies", () => {
      const profile = {
        user_id: "user-1",
        dietary_restrictions: ["vegetarian" as const],
        food_allergies: [],
        allergy_severity: null,
        dietary_notes: null,
      };
      expect(hasAllergies(profile)).toBe(false);
    });
  });

  describe("hasSevereAllergies", () => {
    it("returns true for severe allergies", () => {
      const profile = {
        user_id: "user-1",
        dietary_restrictions: [],
        food_allergies: ["peanuts" as const],
        allergy_severity: "severe" as const,
        dietary_notes: null,
      };
      expect(hasSevereAllergies(profile)).toBe(true);
    });

    it("returns false for mild allergies", () => {
      const profile = {
        user_id: "user-1",
        dietary_restrictions: [],
        food_allergies: ["dairy" as const],
        allergy_severity: "mild" as const,
        dietary_notes: null,
      };
      expect(hasSevereAllergies(profile)).toBe(false);
    });
  });

  describe("aggregateDietaryRestrictions", () => {
    it("returns unique restrictions from all profiles", () => {
      const profiles = [
        {
          user_id: "1",
          dietary_restrictions: ["vegetarian" as const, "gluten_free" as const],
          food_allergies: [],
          allergy_severity: null,
          dietary_notes: null,
        },
        {
          user_id: "2",
          dietary_restrictions: ["vegan" as const, "gluten_free" as const],
          food_allergies: [],
          allergy_severity: null,
          dietary_notes: null,
        },
      ];
      const result = aggregateDietaryRestrictions(profiles);
      expect(result).toContain("vegetarian");
      expect(result).toContain("vegan");
      expect(result).toContain("gluten_free");
      expect(result).toHaveLength(3);
    });
  });

  describe("aggregateAllergies", () => {
    it("returns unique allergies from all profiles", () => {
      const profiles = [
        {
          user_id: "1",
          dietary_restrictions: [],
          food_allergies: ["peanuts" as const, "dairy" as const],
          allergy_severity: "severe" as const,
          dietary_notes: null,
        },
        {
          user_id: "2",
          dietary_restrictions: [],
          food_allergies: ["dairy" as const, "eggs" as const],
          allergy_severity: "mild" as const,
          dietary_notes: null,
        },
      ];
      const result = aggregateAllergies(profiles);
      expect(result).toContain("peanuts");
      expect(result).toContain("dairy");
      expect(result).toContain("eggs");
      expect(result).toHaveLength(3);
    });
  });
});

describe("hasSevereAllergies — edge cases", () => {
  it("returns false when severity is severe but no allergies listed", () => {
    const profile = {
      user_id: "1",
      dietary_restrictions: [],
      food_allergies: [] as import("./summer-camp").FoodAllergy[],
      allergy_severity: "severe" as const,
      dietary_notes: null,
    };
    expect(hasSevereAllergies(profile)).toBe(false);
  });

  it("returns false when allergies present but severity is null", () => {
    const profile = {
      user_id: "1",
      dietary_restrictions: [],
      food_allergies: ["peanuts" as const],
      allergy_severity: null,
      dietary_notes: null,
    };
    expect(hasSevereAllergies(profile)).toBe(false);
  });
});

describe("getMealDietaryConflicts", () => {
  it("returns restrictions not accommodated by the meal", () => {
    const profiles = [
      {
        user_id: "1",
        dietary_restrictions: ["vegetarian" as const, "gluten_free" as const],
        food_allergies: [],
        allergy_severity: null,
        dietary_notes: null,
      },
    ];
    const meal = {
      date: "2025-06-01",
      meal_type: "dinner" as const,
      menu_description: null,
      expected_headcount: 10,
      actual_headcount: null,
      cook_lead_id: "user-1",
      prep_helpers_needed: 2,
      prep_helpers_signed_up: 2,
      notes: null,
    };
    const conflicts = getMealDietaryConflicts(meal, profiles, ["vegetarian"]);
    expect(conflicts).toContain("gluten_free");
    expect(conflicts).not.toContain("vegetarian");
  });
});
