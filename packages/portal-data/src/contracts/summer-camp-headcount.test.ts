import { describe, expect, it } from "vitest";

import { calculateDailyHeadcount } from "./summer-camp";

describe("Daily Headcount", () => {
  describe("calculateDailyHeadcount", () => {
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
        arrival_date: "2025-06-02",
        arrival_time: null,
        departure_date: "2025-06-03",
        departure_time: null,
        needs_ride_from_airport: false,
        needs_ride_to_airport: false,
        flight_info: null,
      },
    ];

    const profiles = [
      {
        user_id: "1",
        dietary_restrictions: ["vegetarian" as const],
        food_allergies: ["peanuts" as const],
        allergy_severity: "severe" as const,
        dietary_notes: null,
      },
      {
        user_id: "2",
        dietary_restrictions: ["vegan" as const],
        food_allergies: [],
        allergy_severity: null,
        dietary_notes: null,
      },
    ];

    it("calculates headcount correctly", () => {
      const result = calculateDailyHeadcount("2025-06-02", attendees, profiles, []);
      expect(result.total_attendees).toBe(2);
      expect(result.arrivals_today).toBe(1);
      expect(result.departures_today).toBe(0);
    });

    it("counts dietary restrictions", () => {
      const result = calculateDailyHeadcount("2025-06-02", attendees, profiles, []);
      expect(result.vegetarian_count).toBe(2); // vegan counts as vegetarian too
      expect(result.vegan_count).toBe(1);
      expect(result.allergy_count).toBe(1);
    });
  });
});

describe("calculateDailyHeadcount — with specific meal RSVPs", () => {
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
  ];

  const profiles = [
    {
      user_id: "1",
      dietary_restrictions: ["gluten_free" as const],
      food_allergies: [],
      allergy_severity: null,
      dietary_notes: null,
    },
  ];

  it("uses specific RSVPs when present for the date", () => {
    const mealRsvps = [{ user_id: "1", date: "2025-06-02", meals: ["breakfast" as const, "lunch" as const] }];
    const result = calculateDailyHeadcount("2025-06-02", attendees, profiles, mealRsvps);
    expect(result.breakfast_count).toBe(1);
    expect(result.lunch_count).toBe(1);
    // dinner has no RSVPs → per-meal fallback to present attendees (PLA-1023)
    expect(result.dinner_count).toBe(1);
    expect(result.gluten_free_count).toBe(1);
  });
});
