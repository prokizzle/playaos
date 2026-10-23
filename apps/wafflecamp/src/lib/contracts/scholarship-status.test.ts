import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertValidScholarshipStatus,
  assertValidScholarshipTransition,
  canExpire,
  canMarkUsed,
  isValidScholarshipTransition,
  SCHOLARSHIP_STATUSES,
  SCHOLARSHIP_TRANSITIONS,
} from "./scholarship-status";

describe("Scholarship Status State Machine", () => {
  describe("isValidScholarshipTransition", () => {
    it("allows assigned → used", () => {
      expect(isValidScholarshipTransition("assigned", "used")).toBe(true);
    });

    it("allows assigned → expired", () => {
      expect(isValidScholarshipTransition("assigned", "expired")).toBe(true);
    });

    it("rejects transitions from terminal status: used", () => {
      expect(isValidScholarshipTransition("used", "assigned")).toBe(false);
      expect(isValidScholarshipTransition("used", "expired")).toBe(false);
    });

    it("rejects transitions from terminal status: expired", () => {
      expect(isValidScholarshipTransition("expired", "assigned")).toBe(false);
      expect(isValidScholarshipTransition("expired", "used")).toBe(false);
    });

    it("returns false for an unknown from status (runtime guard)", () => {
      // @ts-expect-error testing the ?? false runtime fallback when from key is missing
      expect(isValidScholarshipTransition("unknown_status" as never, "assigned")).toBe(false);
    });
  });

  describe("assertValidScholarshipTransition", () => {
    it("does not throw for valid transitions", () => {
      expect(() => assertValidScholarshipTransition("assigned", "used")).not.toThrow();
      expect(() => assertValidScholarshipTransition("assigned", "expired")).not.toThrow();
    });

    it("allows any transition from null (new record)", () => {
      expect(() => assertValidScholarshipTransition(null, "assigned")).not.toThrow();
    });

    it("throws ContractError for invalid transitions", () => {
      expect(() => assertValidScholarshipTransition("used", "assigned")).toThrow(ContractError);
      expect(() => assertValidScholarshipTransition("expired", "used")).toThrow(ContractError);
    });

    it("includes helpful error message", () => {
      try {
        assertValidScholarshipTransition("used", "assigned");
      } catch (e) {
        expect(e).toBeInstanceOf(ContractError);
        expect((e as ContractError).message).toContain("used → assigned");
        expect((e as ContractError).message).toContain("Allowed: [none]");
      }
    });
  });

  describe("assertValidScholarshipStatus", () => {
    it("accepts all valid statuses", () => {
      for (const status of SCHOLARSHIP_STATUSES) {
        expect(() => assertValidScholarshipStatus(status)).not.toThrow();
      }
    });

    it("throws for invalid status strings", () => {
      expect(() => assertValidScholarshipStatus("invalid")).toThrow(ContractError);
      expect(() => assertValidScholarshipStatus("ASSIGNED")).toThrow(ContractError);
      expect(() => assertValidScholarshipStatus("")).toThrow(ContractError);
    });
  });

  describe("canMarkUsed", () => {
    it("allows from assigned", () => {
      expect(canMarkUsed("assigned").allowed).toBe(true);
    });

    it("blocks from used (already used)", () => {
      const result = canMarkUsed("used");
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("must be assigned");
    });

    it("blocks from expired", () => {
      const result = canMarkUsed("expired");
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("must be assigned");
    });
  });

  describe("canExpire", () => {
    it("allows from assigned", () => {
      expect(canExpire("assigned").allowed).toBe(true);
    });

    it("blocks from used", () => {
      const result = canExpire("used");
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("must be assigned");
    });

    it("blocks from expired (already expired)", () => {
      const result = canExpire("expired");
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("must be assigned");
    });
  });

  describe("transition completeness", () => {
    it("every status has an entry in SCHOLARSHIP_TRANSITIONS", () => {
      for (const status of SCHOLARSHIP_STATUSES) {
        expect(SCHOLARSHIP_TRANSITIONS[status]).toBeDefined();
      }
    });

    it("all transition targets are valid statuses", () => {
      for (const status of SCHOLARSHIP_STATUSES) {
        for (const target of SCHOLARSHIP_TRANSITIONS[status]) {
          expect(SCHOLARSHIP_STATUSES).toContain(target);
        }
      }
    });

    it("terminal statuses (used, expired) have no outgoing transitions", () => {
      expect(SCHOLARSHIP_TRANSITIONS.used).toEqual([]);
      expect(SCHOLARSHIP_TRANSITIONS.expired).toEqual([]);
    });
  });
});
