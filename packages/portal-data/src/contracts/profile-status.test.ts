import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertValidProfileStatus,
  assertValidProfileTransition,
  canActivate,
  hasMemberAccessStatus,
  isValidProfileTransition,
  MEMBER_ACCESS_STATUSES,
  PROFILE_STATUS,
  PROFILE_STATUSES,
  PROFILE_TRANSITIONS,
  TERMINAL_PROFILE_STATUSES,
} from "./profile-status";

describe("Profile Status State Machine", () => {
  describe("isValidProfileTransition", () => {
    it("allows registered → pending", () => {
      expect(isValidProfileTransition("registered", "pending")).toBe(true);
    });

    it("allows the full interview flow", () => {
      expect(isValidProfileTransition("pending", "invite_sent")).toBe(true);
      expect(isValidProfileTransition("invite_sent", "interview_scheduled")).toBe(true);
      expect(isValidProfileTransition("interview_scheduled", "interviewed")).toBe(true);
      expect(isValidProfileTransition("interviewed", "approved")).toBe(true);
      expect(isValidProfileTransition("approved", "active")).toBe(true);
    });

    it("allows skipping interview: pending → approved", () => {
      expect(isValidProfileTransition("pending", "approved")).toBe(true);
    });

    it("allows waitlisting from interview statuses", () => {
      expect(isValidProfileTransition("pending", "waitlisted")).toBe(true);
      expect(isValidProfileTransition("invite_sent", "waitlisted")).toBe(true);
      expect(isValidProfileTransition("interview_scheduled", "waitlisted")).toBe(true);
      expect(isValidProfileTransition("interviewed", "waitlisted")).toBe(true);
    });

    it("allows coming off waitlist: waitlisted → approved", () => {
      expect(isValidProfileTransition("waitlisted", "approved")).toBe(true);
    });

    it("allows active ↔ inactive cycle", () => {
      expect(isValidProfileTransition("active", "inactive")).toBe(true);
      expect(isValidProfileTransition("inactive", "active")).toBe(true);
    });

    it("allows refund rollback from active → approved", () => {
      expect(isValidProfileTransition("active", "approved")).toBe(true);
    });

    it("rejects transitions from terminal status (rejected)", () => {
      for (const status of PROFILE_STATUSES) {
        expect(isValidProfileTransition("rejected", status)).toBe(false);
      }
    });

    it("rejects invalid backwards transitions", () => {
      expect(isValidProfileTransition("approved", "pending")).toBe(false);
      expect(isValidProfileTransition("interviewed", "registered")).toBe(false);
      expect(isValidProfileTransition("active", "interviewed")).toBe(false);
    });

    it("rejects skipping required steps", () => {
      expect(isValidProfileTransition("registered", "approved")).toBe(false);
      expect(isValidProfileTransition("registered", "active")).toBe(false);
    });
  });

  describe("assertValidProfileTransition", () => {
    it("does not throw for valid transitions", () => {
      expect(() => assertValidProfileTransition("registered", "pending")).not.toThrow();
      expect(() => assertValidProfileTransition("approved", "active")).not.toThrow();
      expect(() => assertValidProfileTransition("active", "approved")).not.toThrow();
    });

    it("allows any transition from null (new record)", () => {
      expect(() => assertValidProfileTransition(null, "registered")).not.toThrow();
      expect(() => assertValidProfileTransition(null, "active")).not.toThrow();
    });

    it("throws ContractError for invalid transitions", () => {
      expect(() => assertValidProfileTransition("registered", "active")).toThrow(ContractError);
      expect(() => assertValidProfileTransition("rejected", "pending")).toThrow(ContractError);
    });

    it("includes helpful error message", () => {
      try {
        assertValidProfileTransition("rejected", "pending");
      } catch (e) {
        expect(e).toBeInstanceOf(ContractError);
        expect((e as ContractError).message).toContain("rejected → pending");
        expect((e as ContractError).message).toContain("Allowed: [none]");
      }
    });
  });

  describe("assertValidProfileStatus", () => {
    it("accepts all valid statuses", () => {
      for (const status of PROFILE_STATUSES) {
        expect(() => assertValidProfileStatus(status)).not.toThrow();
      }
    });

    it("throws for invalid status strings", () => {
      expect(() => assertValidProfileStatus("invalid")).toThrow(ContractError);
      expect(() => assertValidProfileStatus("ACTIVE")).toThrow(ContractError);
      expect(() => assertValidProfileStatus("")).toThrow(ContractError);
    });
  });

  describe("canActivate", () => {
    it("allows activation from approved", () => {
      expect(canActivate("approved").allowed).toBe(true);
    });

    it("allows reactivation from inactive", () => {
      expect(canActivate("inactive").allowed).toBe(true);
    });

    it("blocks activation from pending", () => {
      const result = canActivate("pending");
      expect(result.allowed).toBe(false);
      expect(result.reason).toBeDefined();
    });

    it("blocks activation from registered", () => {
      expect(canActivate("registered").allowed).toBe(false);
    });

    it("blocks activation from rejected", () => {
      expect(canActivate("rejected").allowed).toBe(false);
    });
  });

  describe("TERMINAL_PROFILE_STATUSES", () => {
    it("contains only rejected", () => {
      expect(TERMINAL_PROFILE_STATUSES).toEqual(["rejected"]);
    });

    it("terminal statuses have no outgoing transitions", () => {
      for (const status of TERMINAL_PROFILE_STATUSES) {
        expect(PROFILE_TRANSITIONS[status]).toEqual([]);
      }
    });
  });

  describe("transition completeness", () => {
    it("every status has an entry in PROFILE_TRANSITIONS", () => {
      for (const status of PROFILE_STATUSES) {
        expect(PROFILE_TRANSITIONS[status]).toBeDefined();
      }
    });

    it("all transition targets are valid statuses", () => {
      for (const status of PROFILE_STATUSES) {
        for (const target of PROFILE_TRANSITIONS[status]) {
          expect(PROFILE_STATUSES).toContain(target);
        }
      }
    });
  });

  describe("PROFILE_STATUS", () => {
    it("maps every status to its own literal", () => {
      for (const status of PROFILE_STATUSES) {
        expect(PROFILE_STATUS[status]).toBe(status);
      }
    });

    it("has no keys beyond PROFILE_STATUSES", () => {
      expect(Object.keys(PROFILE_STATUS).sort()).toEqual([...PROFILE_STATUSES].sort());
    });
  });

  describe("hasMemberAccessStatus", () => {
    it("is true for approved and active", () => {
      expect(MEMBER_ACCESS_STATUSES).toEqual(["approved", "active"]);
      for (const status of MEMBER_ACCESS_STATUSES) {
        expect(hasMemberAccessStatus(status)).toBe(true);
      }
    });

    it("is false for every other status", () => {
      const accessStatuses = new Set<string>(MEMBER_ACCESS_STATUSES);
      for (const status of PROFILE_STATUSES.filter((s) => !accessStatuses.has(s))) {
        expect(hasMemberAccessStatus(status)).toBe(false);
      }
    });

    it("is false for null, undefined, and unknown strings", () => {
      expect(hasMemberAccessStatus(null)).toBe(false);
      expect(hasMemberAccessStatus(undefined)).toBe(false);
      expect(hasMemberAccessStatus("not_a_status")).toBe(false);
    });
  });
});
