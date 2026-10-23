import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertValidProfileStatus,
  assertValidProfileTransition,
  isValidProfileTransition,
  PROFILE_STATUSES,
  PROFILE_TRANSITIONS,
  TERMINAL_PROFILE_STATUSES,
} from "./profile-status";

describe("Profile Status State Machine", () => {
  describe("isValidProfileTransition", () => {
    it("allows registered → pending", () => {
      expect(isValidProfileTransition("registered", "pending")).toBe(true);
    });

    it("allows the full interview flow ending in active", () => {
      expect(isValidProfileTransition("pending", "invite_sent")).toBe(true);
      expect(isValidProfileTransition("invite_sent", "interview_scheduled")).toBe(true);
      expect(isValidProfileTransition("interview_scheduled", "interviewed")).toBe(true);
      expect(isValidProfileTransition("interviewed", "active")).toBe(true);
    });

    it("allows skipping interview: pending → active", () => {
      expect(isValidProfileTransition("pending", "active")).toBe(true);
    });

    it("allows waitlisting from interview statuses", () => {
      expect(isValidProfileTransition("pending", "waitlisted")).toBe(true);
      expect(isValidProfileTransition("invite_sent", "waitlisted")).toBe(true);
      expect(isValidProfileTransition("interview_scheduled", "waitlisted")).toBe(true);
      expect(isValidProfileTransition("interviewed", "waitlisted")).toBe(true);
    });

    it("allows coming off waitlist: waitlisted → active", () => {
      expect(isValidProfileTransition("waitlisted", "active")).toBe(true);
    });

    it("allows active ↔ inactive cycle", () => {
      expect(isValidProfileTransition("active", "inactive")).toBe(true);
      expect(isValidProfileTransition("inactive", "active")).toBe(true);
    });

    it("rejects transitions from terminal status (rejected)", () => {
      for (const status of PROFILE_STATUSES) {
        expect(isValidProfileTransition("rejected", status)).toBe(false);
      }
    });

    it("rejects active → approved (approved no longer exists in profile)", () => {
      // biome-ignore lint/suspicious/noExplicitAny: testing that removed status is rejected
      expect(isValidProfileTransition("active", "approved" as any)).toBe(false);
    });

    it("returns false when from status is not in transition map (line 59 ?? false branch)", () => {
      const unknownStatus = "nonexistent" as unknown as Parameters<typeof isValidProfileTransition>[0];
      expect(isValidProfileTransition(unknownStatus, "active")).toBe(false);
    });

    it("rejects backwards transitions", () => {
      expect(isValidProfileTransition("active", "pending")).toBe(false);
      expect(isValidProfileTransition("interviewed", "registered")).toBe(false);
    });

    it("allows admin actions from registered", () => {
      expect(isValidProfileTransition("registered", "invite_sent")).toBe(true);
      expect(isValidProfileTransition("registered", "active")).toBe(true);
      expect(isValidProfileTransition("registered", "waitlisted")).toBe(true);
      expect(isValidProfileTransition("registered", "rejected")).toBe(true);
    });
  });

  describe("assertValidProfileTransition", () => {
    it("does not throw for valid transitions", () => {
      expect(() => assertValidProfileTransition("registered", "pending")).not.toThrow();
      expect(() => assertValidProfileTransition("interviewed", "active")).not.toThrow();
    });

    it("allows any transition from null (new record)", () => {
      expect(() => assertValidProfileTransition(null, "registered")).not.toThrow();
      expect(() => assertValidProfileTransition(null, "active")).not.toThrow();
    });

    it("throws ContractError for invalid transitions", () => {
      expect(() => assertValidProfileTransition("active", "pending")).toThrow(ContractError);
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

    it("rejects approved (no longer a valid profile status)", () => {
      expect(() => assertValidProfileStatus("approved")).toThrow(ContractError);
    });

    it("throws for invalid status strings", () => {
      expect(() => assertValidProfileStatus("invalid")).toThrow(ContractError);
      expect(() => assertValidProfileStatus("ACTIVE")).toThrow(ContractError);
      expect(() => assertValidProfileStatus("")).toThrow(ContractError);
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

    it("approved is not a valid profile status", () => {
      expect(PROFILE_STATUSES).not.toContain("approved");
    });
  });
});
