import { describe, expect, it } from "vitest";

import {
  APPLICATION_STATUSES,
  assertNotTerminal,
  assertValidStatus,
  assertValidTransition,
  canApprove,
  canMarkInterviewComplete,
  canSendInterviewInvite,
  DECISION_STATUSES,
  getNextPossibleStatuses,
  getStatusesThatCanTransitionTo,
  isValidTransition,
  TERMINAL_STATUSES,
} from "./application-status";
import { ContractError } from "./index";

describe("Application Status State Machine", () => {
  describe("isValidTransition", () => {
    it("allows draft → pending", () => {
      expect(isValidTransition("draft", "pending")).toBe(true);
    });

    it("allows pending → invite_sent", () => {
      expect(isValidTransition("pending", "invite_sent")).toBe(true);
    });

    it("allows interview flow: invite_sent → interview_scheduled → interviewed", () => {
      expect(isValidTransition("invite_sent", "interview_scheduled")).toBe(true);
      expect(isValidTransition("interview_scheduled", "interviewed")).toBe(true);
    });

    it("allows skipping interview: pending → approved", () => {
      expect(isValidTransition("pending", "approved")).toBe(true);
    });

    it("allows decisions from interviewed status", () => {
      expect(isValidTransition("interviewed", "approved")).toBe(true);
      expect(isValidTransition("interviewed", "waitlisted")).toBe(true);
      expect(isValidTransition("interviewed", "rejected")).toBe(true);
    });

    it("allows waitlisted → approved (off waitlist)", () => {
      expect(isValidTransition("waitlisted", "approved")).toBe(true);
    });

    it("rejects transitions from terminal statuses", () => {
      expect(isValidTransition("approved", "rejected")).toBe(false);
      expect(isValidTransition("rejected", "approved")).toBe(false);
    });

    it("rejects backwards transitions", () => {
      expect(isValidTransition("interviewed", "pending")).toBe(false);
      expect(isValidTransition("approved", "pending")).toBe(false);
    });

    it("rejects skipping required steps", () => {
      expect(isValidTransition("draft", "approved")).toBe(false);
      expect(isValidTransition("draft", "interviewed")).toBe(false);
    });

    it("returns false when from status is not in transition map (line 61 ?? false branch)", () => {
      const unknownStatus = "nonexistent" as unknown as Parameters<typeof isValidTransition>[0];
      expect(isValidTransition(unknownStatus, "approved")).toBe(false);
    });
  });

  describe("assertValidTransition", () => {
    it("does not throw for valid transitions", () => {
      expect(() => assertValidTransition("pending", "invite_sent")).not.toThrow();
    });

    it("allows any transition from null (new record)", () => {
      expect(() => assertValidTransition(null, "draft")).not.toThrow();
      expect(() => assertValidTransition(null, "pending")).not.toThrow();
    });

    it("throws ContractError for invalid transitions", () => {
      expect(() => assertValidTransition("draft", "approved")).toThrow(ContractError);
      expect(() => assertValidTransition("approved", "pending")).toThrow(ContractError);
    });

    it("includes helpful error message", () => {
      try {
        assertValidTransition("approved", "pending");
      } catch (e) {
        expect(e).toBeInstanceOf(ContractError);
        expect((e as ContractError).message).toContain("approved → pending");
        expect((e as ContractError).message).toContain("Allowed: [none]");
      }
    });
  });

  describe("assertNotTerminal", () => {
    it("does not throw for non-terminal statuses", () => {
      expect(() => assertNotTerminal("pending")).not.toThrow();
      expect(() => assertNotTerminal("interviewed")).not.toThrow();
      expect(() => assertNotTerminal("waitlisted")).not.toThrow();
    });

    it("throws for terminal statuses", () => {
      expect(() => assertNotTerminal("approved")).toThrow(ContractError);
      expect(() => assertNotTerminal("rejected")).toThrow(ContractError);
    });

    it("does not throw for null", () => {
      expect(() => assertNotTerminal(null)).not.toThrow();
    });
  });

  describe("assertValidStatus", () => {
    it("accepts all valid statuses", () => {
      for (const status of APPLICATION_STATUSES) {
        expect(() => assertValidStatus(status)).not.toThrow();
      }
    });

    it("throws for invalid status strings", () => {
      expect(() => assertValidStatus("invalid")).toThrow(ContractError);
      expect(() => assertValidStatus("APPROVED")).toThrow(ContractError); // Case sensitive
      expect(() => assertValidStatus("")).toThrow(ContractError);
    });
  });

  describe("getStatusesThatCanTransitionTo", () => {
    it("returns correct statuses for approved", () => {
      const sources = getStatusesThatCanTransitionTo("approved");
      expect(sources).toContain("pending");
      expect(sources).toContain("invite_sent");
      expect(sources).toContain("interviewed");
      expect(sources).toContain("waitlisted");
      expect(sources).not.toContain("draft");
      expect(sources).not.toContain("rejected");
    });

    it("returns only draft for pending", () => {
      const sources = getStatusesThatCanTransitionTo("pending");
      expect(sources).toEqual(["draft"]);
    });
  });

  describe("getNextPossibleStatuses", () => {
    it("returns correct next statuses from pending", () => {
      const next = getNextPossibleStatuses("pending");
      expect(next).toContain("invite_sent");
      expect(next).toContain("approved");
      expect(next).toContain("waitlisted");
      expect(next).toContain("rejected");
    });

    it("returns empty array for terminal statuses", () => {
      expect(getNextPossibleStatuses("approved")).toEqual([]);
      expect(getNextPossibleStatuses("rejected")).toEqual([]);
    });

    it("returns empty array when status not in transition map (line 115 ?? [] branch)", () => {
      const unknownStatus = "nonexistent" as unknown as Parameters<typeof getNextPossibleStatuses>[0];
      expect(getNextPossibleStatuses(unknownStatus)).toEqual([]);
    });
  });

  describe("canApprove", () => {
    it("allows approval from interviewed with agreed principles", () => {
      const result = canApprove("interviewed", true);
      expect(result.allowed).toBe(true);
    });

    it("blocks approval without agreed principles", () => {
      const result = canApprove("interviewed", false);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("principles");
    });

    it("blocks approval when agreesToPrinciples is null", () => {
      const result = canApprove("interviewed", null);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("principles");
    });

    it("blocks approval from terminal status", () => {
      const result = canApprove("approved", true);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("terminal");
    });

    it("blocks approval from draft", () => {
      const result = canApprove("draft", true);
      expect(result.allowed).toBe(false);
    });
  });

  describe("canSendInterviewInvite", () => {
    it("allows from pending", () => {
      expect(canSendInterviewInvite("pending").allowed).toBe(true);
    });

    it("blocks from draft", () => {
      const result = canSendInterviewInvite("draft");
      expect(result.allowed).toBe(false);
    });

    it("blocks from interviewed", () => {
      const result = canSendInterviewInvite("interviewed");
      expect(result.allowed).toBe(false);
    });
  });

  describe("canMarkInterviewComplete", () => {
    it("allows from invite_sent", () => {
      expect(canMarkInterviewComplete("invite_sent").allowed).toBe(true);
    });

    it("allows from interview_scheduled", () => {
      expect(canMarkInterviewComplete("interview_scheduled").allowed).toBe(true);
    });

    it("blocks from pending", () => {
      const result = canMarkInterviewComplete("pending");
      expect(result.allowed).toBe(false);
    });
  });

  describe("status constants", () => {
    it("TERMINAL_STATUSES contains approved and rejected", () => {
      expect(TERMINAL_STATUSES).toContain("approved");
      expect(TERMINAL_STATUSES).toContain("rejected");
      expect(TERMINAL_STATUSES).not.toContain("waitlisted");
    });

    it("DECISION_STATUSES contains all decision outcomes", () => {
      expect(DECISION_STATUSES).toContain("approved");
      expect(DECISION_STATUSES).toContain("waitlisted");
      expect(DECISION_STATUSES).toContain("rejected");
    });
  });
});
