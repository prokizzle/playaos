import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import { assertEventHasCapacity, hasCapacity } from "./summer-camp";

describe("Attendance Tracking", () => {
  describe("hasCapacity", () => {
    it("returns true for no limit", () => {
      expect(hasCapacity(100, null)).toBe(true);
    });

    it("returns true when under limit", () => {
      expect(hasCapacity(10, 20)).toBe(true);
    });

    it("returns false when at limit", () => {
      expect(hasCapacity(20, 20)).toBe(false);
    });

    it("returns false when over limit", () => {
      expect(hasCapacity(25, 20)).toBe(false);
    });
  });

  describe("assertEventHasCapacity", () => {
    it("passes when capacity available", () => {
      expect(() => assertEventHasCapacity(10, 20)).not.toThrow();
    });

    it("throws when at capacity", () => {
      expect(() => assertEventHasCapacity(20, 20)).toThrow(ContractError);
    });
  });
});
