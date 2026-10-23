import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertValidMatchingTransition,
  isValidMatchingTransition,
  RIDESHARE_MATCHING_STATUSES,
  TERMINAL_MATCHING_STATUSES,
} from "./rideshare-matching";

describe("Rideshare Matching Status State Machine", () => {
  describe("isValidMatchingTransition", () => {
    it("allows pending → confirmed", () => {
      expect(isValidMatchingTransition("pending", "confirmed")).toBe(true);
    });

    it("allows pending → cancelled", () => {
      expect(isValidMatchingTransition("pending", "cancelled")).toBe(true);
    });

    it("allows confirmed → cancelled", () => {
      expect(isValidMatchingTransition("confirmed", "cancelled")).toBe(true);
    });

    it("rejects confirmed → pending", () => {
      expect(isValidMatchingTransition("confirmed", "pending")).toBe(false);
    });

    it("rejects all transitions from cancelled", () => {
      for (const next of RIDESHARE_MATCHING_STATUSES) {
        expect(isValidMatchingTransition("cancelled", next)).toBe(false);
      }
    });

    it("rejects self-transitions", () => {
      for (const status of RIDESHARE_MATCHING_STATUSES) {
        expect(isValidMatchingTransition(status, status)).toBe(false);
      }
    });

    it("returns false for an unknown from status (runtime guard)", () => {
      // @ts-expect-error testing the ?? false runtime fallback when from key is missing
      expect(isValidMatchingTransition("unknown_status" as never, "pending")).toBe(false);
    });
  });

  describe("assertValidMatchingTransition", () => {
    it("does not throw for valid transitions", () => {
      expect(() => assertValidMatchingTransition("pending", "confirmed")).not.toThrow();
      expect(() => assertValidMatchingTransition("pending", "cancelled")).not.toThrow();
      expect(() => assertValidMatchingTransition("confirmed", "cancelled")).not.toThrow();
    });

    it("throws ContractError for invalid transitions", () => {
      expect(() => assertValidMatchingTransition("cancelled", "pending")).toThrow(ContractError);
      expect(() => assertValidMatchingTransition("confirmed", "pending")).toThrow(ContractError);
    });

    it("error message identifies the invalid transition", () => {
      expect(() => assertValidMatchingTransition("cancelled", "pending")).toThrow("cancelled → pending");
    });
  });

  describe("TERMINAL_MATCHING_STATUSES", () => {
    it("includes cancelled", () => {
      expect(TERMINAL_MATCHING_STATUSES).toContain("cancelled");
    });

    it("does not include pending or confirmed", () => {
      expect(TERMINAL_MATCHING_STATUSES).not.toContain("pending");
      expect(TERMINAL_MATCHING_STATUSES).not.toContain("confirmed");
    });
  });
});
