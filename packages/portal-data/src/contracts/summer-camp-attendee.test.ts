import { describe, expect, it } from "vitest";

import {
  calculateEventTotals,
  getIncompleteProfiles,
  getUnpaidAttendees,
  isAttendeeProfileComplete,
} from "./summer-camp";

describe("Attendee Summary", () => {
  const createAttendeeSummary = (overrides = {}): import("./summer-camp").AttendeeSummary => ({
    user_id: "user-1",
    name: "Test User",
    rsvp_status: "confirmed",
    lodging_type: "airbnb",
    arrival_date: "2025-06-01",
    departure_date: "2025-06-03",
    dietary_restrictions: [],
    food_allergies: [],
    tasks_signed_up: 2,
    tasks_completed: 1,
    shopping_items_assigned: 3,
    shopping_items_purchased: 2,
    amount_owed: 100,
    amount_paid: 50,
    ...overrides,
  });

  describe("isAttendeeProfileComplete", () => {
    it("returns true for complete profile", () => {
      const attendee = createAttendeeSummary();
      expect(isAttendeeProfileComplete(attendee)).toBe(true);
    });

    it("returns false for missing arrival date", () => {
      const attendee = createAttendeeSummary({ arrival_date: null });
      expect(isAttendeeProfileComplete(attendee)).toBe(false);
    });

    it("returns false for pending RSVP", () => {
      const attendee = createAttendeeSummary({ rsvp_status: "pending" as const });
      expect(isAttendeeProfileComplete(attendee)).toBe(false);
    });
  });

  describe("getIncompleteProfiles", () => {
    it("returns confirmed attendees with incomplete profiles", () => {
      const attendees = [
        createAttendeeSummary({ user_id: "1" }),
        createAttendeeSummary({ user_id: "2", arrival_date: null }),
        createAttendeeSummary({ user_id: "3", rsvp_status: "pending" as const }),
      ];
      const result = getIncompleteProfiles(attendees);
      expect(result).toHaveLength(1);
      expect(result[0].user_id).toBe("2");
    });
  });

  describe("getUnpaidAttendees", () => {
    it("returns confirmed attendees who owe money", () => {
      const attendees = [
        createAttendeeSummary({ user_id: "1", amount_owed: 100, amount_paid: 100 }),
        createAttendeeSummary({ user_id: "2", amount_owed: 100, amount_paid: 50 }),
        createAttendeeSummary({ user_id: "3", rsvp_status: "pending" as const, amount_owed: 100, amount_paid: 0 }),
      ];
      const result = getUnpaidAttendees(attendees);
      expect(result).toHaveLength(1);
      expect(result[0].user_id).toBe("2");
    });
  });

  describe("calculateEventTotals", () => {
    it("calculates event totals correctly", () => {
      const attendees = [
        createAttendeeSummary({
          user_id: "1",
          amount_owed: 100,
          amount_paid: 100,
          tasks_completed: 2,
          shopping_items_purchased: 3,
        }),
        createAttendeeSummary({
          user_id: "2",
          amount_owed: 100,
          amount_paid: 50,
          tasks_completed: 1,
          shopping_items_purchased: 2,
        }),
        createAttendeeSummary({ user_id: "3", rsvp_status: "pending" as const }),
      ];
      const result = calculateEventTotals(attendees);
      expect(result.total_confirmed).toBe(2);
      expect(result.total_pending).toBe(1);
      expect(result.total_amount_owed).toBe(300);
      expect(result.total_amount_paid).toBe(200);
      expect(result.total_tasks_completed).toBe(4);
      expect(result.total_shopping_purchased).toBe(7);
    });
  });
});

describe("isAttendeeProfileComplete — missing departure_date", () => {
  it("returns false when departure_date is null", () => {
    const attendee: import("./summer-camp").AttendeeSummary = {
      user_id: "user-1",
      name: "Test",
      rsvp_status: "confirmed",
      lodging_type: "airbnb",
      arrival_date: "2025-06-01",
      departure_date: null,
      dietary_restrictions: [],
      food_allergies: [],
      tasks_signed_up: 0,
      tasks_completed: 0,
      shopping_items_assigned: 0,
      shopping_items_purchased: 0,
      amount_owed: 0,
      amount_paid: 0,
    };
    expect(isAttendeeProfileComplete(attendee)).toBe(false);
  });
});
