import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertValidMealType,
  calculateMealHeadcount,
  getMealsWithoutCooks,
  MEAL_TYPES,
  mealHasEnoughHelpers,
} from "./summer-camp";

describe("Meal Planning", () => {
  describe("assertValidMealType", () => {
    it("accepts valid meal types", () => {
      for (const meal of MEAL_TYPES) {
        expect(() => assertValidMealType(meal)).not.toThrow();
      }
    });

    it("rejects invalid meal type", () => {
      expect(() => assertValidMealType("brunch")).toThrow(ContractError);
    });
  });

  describe("calculateMealHeadcount", () => {
    const attendees = [
      {
        user_id: "1",
        arrival_date: "2025-06-01",
        arrival_time: null,
        departure_date: "2025-06-03",
        departure_time: null,
        needs_ride_from_airport: false,
        needs_ride_to_airport: false,
        flight_info: null,
      },
      {
        user_id: "2",
        arrival_date: "2025-06-01",
        arrival_time: null,
        departure_date: "2025-06-03",
        departure_time: null,
        needs_ride_from_airport: false,
        needs_ride_to_airport: false,
        flight_info: null,
      },
    ];

    it("counts RSVPs for specific meal", () => {
      const mealRsvps = [
        { user_id: "1", date: "2025-06-01", meals: ["breakfast" as const, "dinner" as const] },
        { user_id: "2", date: "2025-06-01", meals: ["dinner" as const] },
      ];
      expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "breakfast")).toBe(1);
      expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "dinner")).toBe(2);
    });

    it("defaults to all attendees when no RSVPs", () => {
      expect(calculateMealHeadcount(attendees, [], "2025-06-01", "breakfast")).toBe(2);
    });

    // PLA-1023: fallback is per-meal, not per-day. A breakfast RSVP must not
    // make lunch/dinner report 0 when nobody answered those meals.
    it("falls back per meal when other meals that day have RSVPs", () => {
      const mealRsvps = [{ user_id: "1", date: "2025-06-01", meals: ["breakfast" as const] }];
      expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "breakfast")).toBe(1);
      expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "lunch")).toBe(2);
      expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "dinner")).toBe(2);
    });
  });

  describe("mealHasEnoughHelpers", () => {
    it("returns true when helpers >= needed", () => {
      const meal = {
        date: "2025-06-01",
        meal_type: "dinner" as const,
        menu_description: null,
        expected_headcount: 20,
        actual_headcount: null,
        cook_lead_id: "user-1",
        prep_helpers_needed: 3,
        prep_helpers_signed_up: 3,
        notes: null,
      };
      expect(mealHasEnoughHelpers(meal)).toBe(true);
    });

    it("returns false when helpers < needed", () => {
      const meal = {
        date: "2025-06-01",
        meal_type: "dinner" as const,
        menu_description: null,
        expected_headcount: 20,
        actual_headcount: null,
        cook_lead_id: "user-1",
        prep_helpers_needed: 3,
        prep_helpers_signed_up: 1,
        notes: null,
      };
      expect(mealHasEnoughHelpers(meal)).toBe(false);
    });
  });

  describe("getMealsWithoutCooks", () => {
    it("returns meals without cook leads", () => {
      const meals = [
        {
          date: "2025-06-01",
          meal_type: "breakfast" as const,
          menu_description: null,
          expected_headcount: 20,
          actual_headcount: null,
          cook_lead_id: null,
          prep_helpers_needed: 2,
          prep_helpers_signed_up: 0,
          notes: null,
        },
        {
          date: "2025-06-01",
          meal_type: "dinner" as const,
          menu_description: null,
          expected_headcount: 20,
          actual_headcount: null,
          cook_lead_id: "user-1",
          prep_helpers_needed: 3,
          prep_helpers_signed_up: 2,
          notes: null,
        },
      ];
      const result = getMealsWithoutCooks(meals);
      expect(result).toHaveLength(1);
      expect(result[0].meal_type).toBe("breakfast");
    });
  });
});

describe("calculateMealHeadcount — additional branches", () => {
  const attendees = [
    {
      user_id: "1",
      arrival_date: "2025-06-01",
      arrival_time: null,
      departure_date: "2025-06-03",
      departure_time: null,
      needs_ride_from_airport: false,
      needs_ride_to_airport: false,
      flight_info: null,
    },
    {
      user_id: "2",
      arrival_date: "2025-06-01",
      arrival_time: null,
      departure_date: "2025-06-03",
      departure_time: null,
      needs_ride_from_airport: false,
      needs_ride_to_airport: false,
      flight_info: null,
    },
  ];

  it("falls back to present attendees when this meal has no RSVPs (even if other meals that day do)", () => {
    const mealRsvps = [{ user_id: "1", date: "2025-06-01", meals: ["dinner" as const] }];
    // dinner has RSVPs; breakfast does not → per-meal fallback (PLA-1023)
    expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "breakfast")).toBe(2);
    expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "dinner")).toBe(1);
  });

  it("excludes non-present users from RSVP count", () => {
    const mealRsvps = [
      { user_id: "1", date: "2025-06-01", meals: ["breakfast" as const] },
      { user_id: "absent-user", date: "2025-06-01", meals: ["breakfast" as const] },
    ];
    // absent-user is not in attendees list so should not be counted
    expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "breakfast")).toBe(1);
  });

  it("falls back to full attendee count when RSVPs exist only for a different date", () => {
    const mealRsvps = [{ user_id: "1", date: "2025-06-02", meals: ["breakfast" as const] }];
    // RSVPs exist but not for 2025-06-01 → no per-meal RSVPs that day → count all attendees
    expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "breakfast")).toBe(2);
  });
});
