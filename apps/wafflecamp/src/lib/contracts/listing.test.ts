import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import { assertValidListingTransition, isValidListingTransition, LISTING_STATUSES } from "./listing";

describe("Listing Status State Machine", () => {
  describe("isValidListingTransition", () => {
    it("allows active → removed", () => {
      expect(isValidListingTransition("active", "removed")).toBe(true);
    });

    it("allows removed → active (restoration)", () => {
      expect(isValidListingTransition("removed", "active")).toBe(true);
    });

    it("rejects self-transitions", () => {
      for (const status of LISTING_STATUSES) {
        expect(isValidListingTransition(status, status)).toBe(false);
      }
    });
  });

  describe("assertValidListingTransition", () => {
    it("does not throw for valid transitions", () => {
      expect(() => assertValidListingTransition("active", "removed")).not.toThrow();
      expect(() => assertValidListingTransition("removed", "active")).not.toThrow();
    });

    it("throws ContractError for self-transitions", () => {
      expect(() => assertValidListingTransition("active", "active")).toThrow(ContractError);
      expect(() => assertValidListingTransition("removed", "removed")).toThrow(ContractError);
    });

    it("error message identifies the invalid transition", () => {
      expect(() => assertValidListingTransition("active", "active")).toThrow("active → active");
    });
  });
});

describe("listing.ts – branch coverage", () => {
  it("returns false via ?? false when from status is unknown (line 33 ?? branch)", () => {
    // Cast unknown status to bypass TypeScript — exercises LISTING_TRANSITIONS[from] === undefined path
    expect(isValidListingTransition("unknown" as never, "active")).toBe(false);
  });

  it("uses 'none' fallback in error message when from status has no transitions (line 43 || branch)", () => {
    // An unknown from status → LISTING_TRANSITIONS[from] is undefined → join returns undefined → || "none"
    expect(() => assertValidListingTransition("unknown" as never, "active")).toThrow("none");
  });
});
