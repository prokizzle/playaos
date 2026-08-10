import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import { assertValidCostPerPerson, calculateAmountOwed, calculateBalance, isPaidInFull } from "./summer-camp";

describe("Cost Calculation", () => {
  const costs = {
    airbnb_cost_per_person: 75,
    food_cost_per_person: 25,
  };

  describe("calculateAmountOwed", () => {
    it("calculates airbnb + food", () => {
      const rsvp = { lodging_type: "airbnb" as const, owes_airbnb: true, owes_food: true, amount_paid: 0 };
      expect(calculateAmountOwed(rsvp, costs)).toBe(100);
    });

    it("calculates food only for camping", () => {
      const rsvp = { lodging_type: "camping" as const, owes_airbnb: false, owes_food: true, amount_paid: 0 };
      expect(calculateAmountOwed(rsvp, costs)).toBe(25);
    });

    it("ignores airbnb flag for non-airbnb lodging", () => {
      const rsvp = { lodging_type: "camping" as const, owes_airbnb: true, owes_food: true, amount_paid: 0 };
      expect(calculateAmountOwed(rsvp, costs)).toBe(25);
    });

    it("returns 0 for day trip with no food", () => {
      const rsvp = { lodging_type: "day_trip" as const, owes_airbnb: false, owes_food: false, amount_paid: 0 };
      expect(calculateAmountOwed(rsvp, costs)).toBe(0);
    });
  });

  describe("calculateBalance", () => {
    it("returns owed - paid", () => {
      const rsvp = { lodging_type: "airbnb" as const, owes_airbnb: true, owes_food: true, amount_paid: 50 };
      expect(calculateBalance(rsvp, costs)).toBe(50);
    });

    it("returns negative for overpayment", () => {
      const rsvp = { lodging_type: "airbnb" as const, owes_airbnb: true, owes_food: true, amount_paid: 150 };
      expect(calculateBalance(rsvp, costs)).toBe(-50);
    });
  });

  describe("isPaidInFull", () => {
    it("returns true when paid >= owed", () => {
      const rsvp = { lodging_type: "airbnb" as const, owes_airbnb: true, owes_food: true, amount_paid: 100 };
      expect(isPaidInFull(rsvp, costs)).toBe(true);
    });

    it("returns true for overpayment", () => {
      const rsvp = { lodging_type: "airbnb" as const, owes_airbnb: true, owes_food: true, amount_paid: 150 };
      expect(isPaidInFull(rsvp, costs)).toBe(true);
    });

    it("returns false when balance remaining", () => {
      const rsvp = { lodging_type: "airbnb" as const, owes_airbnb: true, owes_food: true, amount_paid: 50 };
      expect(isPaidInFull(rsvp, costs)).toBe(false);
    });
  });

  describe("assertValidCostPerPerson", () => {
    it("accepts valid costs", () => {
      expect(() => assertValidCostPerPerson(0, "food")).not.toThrow();
      expect(() => assertValidCostPerPerson(100, "airbnb")).not.toThrow();
    });

    it("rejects negative costs", () => {
      expect(() => assertValidCostPerPerson(-10, "food")).toThrow(ContractError);
    });

    it("rejects unreasonably high costs", () => {
      expect(() => assertValidCostPerPerson(1001, "airbnb")).toThrow(ContractError);
    });
  });
});

describe("calculateAmountOwed — edge cases", () => {
  const costs = { airbnb_cost_per_person: 200, food_cost_per_person: 50 };

  it("returns 0 when not airbnb and no food", () => {
    const rsvp = { lodging_type: "camping" as const, owes_airbnb: true, owes_food: false, amount_paid: 0 };
    expect(calculateAmountOwed(rsvp, costs)).toBe(0);
  });

  it("includes only food when camping and owes food", () => {
    const rsvp = { lodging_type: "camping" as const, owes_airbnb: true, owes_food: true, amount_paid: 0 };
    expect(calculateAmountOwed(rsvp, costs)).toBe(50);
  });

  it("returns 0 when owes_airbnb is false even for airbnb lodging", () => {
    const rsvp = { lodging_type: "airbnb" as const, owes_airbnb: false, owes_food: false, amount_paid: 0 };
    expect(calculateAmountOwed(rsvp, costs)).toBe(0);
  });
});
