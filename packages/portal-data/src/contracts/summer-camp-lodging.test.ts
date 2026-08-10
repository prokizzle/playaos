import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertBedConsistency,
  assertValidLodgingType,
  LODGING_TYPES,
  lodgingHasAirbnbCost,
  lodgingRequiresBed,
} from "./summer-camp";

describe("Lodging Types", () => {
  describe("assertValidLodgingType", () => {
    it("accepts valid types", () => {
      for (const type of LODGING_TYPES) {
        expect(() => assertValidLodgingType(type)).not.toThrow();
      }
    });

    it("rejects invalid type", () => {
      expect(() => assertValidLodgingType("hotel")).toThrow(ContractError);
    });
  });

  describe("lodgingRequiresBed", () => {
    it("returns true for airbnb", () => {
      expect(lodgingRequiresBed("airbnb")).toBe(true);
    });

    it("returns false for camping and day_trip", () => {
      expect(lodgingRequiresBed("camping")).toBe(false);
      expect(lodgingRequiresBed("day_trip")).toBe(false);
    });
  });

  describe("lodgingHasAirbnbCost", () => {
    it("returns true for airbnb", () => {
      expect(lodgingHasAirbnbCost("airbnb")).toBe(true);
    });

    it("returns false for others", () => {
      expect(lodgingHasAirbnbCost("camping")).toBe(false);
      expect(lodgingHasAirbnbCost("day_trip")).toBe(false);
    });
  });

  describe("assertBedConsistency", () => {
    it("allows airbnb with bed request", () => {
      expect(() => assertBedConsistency("airbnb", true)).not.toThrow();
    });

    it("allows airbnb without bed request", () => {
      expect(() => assertBedConsistency("airbnb", false)).not.toThrow();
    });

    it("allows camping without bed request", () => {
      expect(() => assertBedConsistency("camping", false)).not.toThrow();
    });

    it("throws for camping with bed request", () => {
      expect(() => assertBedConsistency("camping", true)).toThrow(ContractError);
    });

    it("throws for day_trip with bed request", () => {
      expect(() => assertBedConsistency("day_trip", true)).toThrow(ContractError);
    });
  });
});
