import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import { assertValidRsvpStatus, assertValidRsvpTransition, isValidRsvpTransition, RSVP_STATUSES } from "./summer-camp";

describe("RSVP State Machine", () => {
  describe("isValidRsvpTransition", () => {
    it("allows same-state transitions", () => {
      for (const status of RSVP_STATUSES) {
        expect(isValidRsvpTransition(status, status)).toBe(true);
      }
    });

    it("allows pending -> confirmed", () => {
      expect(isValidRsvpTransition("pending", "confirmed")).toBe(true);
    });

    it("allows pending -> cancelled", () => {
      expect(isValidRsvpTransition("pending", "cancelled")).toBe(true);
    });

    it("allows confirmed -> cancelled", () => {
      expect(isValidRsvpTransition("confirmed", "cancelled")).toBe(true);
    });

    it("allows cancelled -> pending (re-RSVP)", () => {
      expect(isValidRsvpTransition("cancelled", "pending")).toBe(true);
    });

    it("blocks confirmed -> pending directly", () => {
      expect(isValidRsvpTransition("confirmed", "pending")).toBe(false);
    });
  });

  describe("assertValidRsvpTransition", () => {
    it("allows null -> any status", () => {
      for (const status of RSVP_STATUSES) {
        expect(() => assertValidRsvpTransition(null, status)).not.toThrow();
      }
    });

    it("throws for invalid transitions", () => {
      expect(() => assertValidRsvpTransition("confirmed", "pending")).toThrow(ContractError);
    });
  });

  describe("assertValidRsvpStatus", () => {
    it("accepts valid statuses", () => {
      for (const status of RSVP_STATUSES) {
        expect(() => assertValidRsvpStatus(status)).not.toThrow();
      }
    });

    it("rejects invalid status", () => {
      expect(() => assertValidRsvpStatus("attending")).toThrow(ContractError);
    });
  });
});

describe("RSVP Transition — same-state early return", () => {
  it("allows same-state RSVP transition (from === to)", () => {
    expect(() => assertValidRsvpTransition("pending", "pending")).not.toThrow();
    expect(() => assertValidRsvpTransition("confirmed", "confirmed")).not.toThrow();
    expect(() => assertValidRsvpTransition("cancelled", "cancelled")).not.toThrow();
  });
});

describe("assertValidRsvpTransition — valid non-same-state transition", () => {
  it("does not throw for a valid transition that is not same-state", () => {
    // Exercises the false branch of `if (!isValidRsvpTransition(from, to))`
    expect(() => assertValidRsvpTransition("pending", "confirmed")).not.toThrow();
    expect(() => assertValidRsvpTransition("confirmed", "cancelled")).not.toThrow();
    expect(() => assertValidRsvpTransition("cancelled", "pending")).not.toThrow();
  });
});
