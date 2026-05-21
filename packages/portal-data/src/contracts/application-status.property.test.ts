import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  APPLICATION_STATUSES,
  assertNotTerminal,
  canApprove,
  canMarkInterviewComplete,
  canSendInterviewInvite,
  getNextPossibleStatuses,
  getStatusesThatCanTransitionTo,
  isValidTransition,
  TERMINAL_STATUSES,
} from "./application-status";

// ---------------------------------------------------------------------------
// State Machine Structural Properties
// ---------------------------------------------------------------------------

describe("Application status state machine (property-based)", () => {
  it("terminal statuses have no next statuses", () => {
    for (const status of TERMINAL_STATUSES) {
      expect(getNextPossibleStatuses(status).length).toBe(0);
    }
  });

  it("non-terminal statuses have at least one next status", () => {
    fc.assert(
      fc.property(fc.constantFrom(...APPLICATION_STATUSES), (status) => {
        if (!TERMINAL_STATUSES.includes(status)) {
          expect(getNextPossibleStatuses(status).length).toBeGreaterThan(0);
        }
      }),
    );
  });

  it("isValidTransition(from, to) iff to is in getNextPossibleStatuses(from)", () => {
    fc.assert(
      fc.property(fc.constantFrom(...APPLICATION_STATUSES), fc.constantFrom(...APPLICATION_STATUSES), (from, to) => {
        const nexts = getNextPossibleStatuses(from);
        expect(isValidTransition(from, to)).toBe(nexts.includes(to));
      }),
    );
  });

  it("getStatusesThatCanTransitionTo: each source in result satisfies isValidTransition(source, target)", () => {
    fc.assert(
      fc.property(fc.constantFrom(...APPLICATION_STATUSES), (target) => {
        const sources = getStatusesThatCanTransitionTo(target);
        for (const source of sources) {
          expect(isValidTransition(source, target)).toBe(true);
        }
      }),
    );
  });

  it("no self-transitions: isValidTransition(s, s) is false for all statuses", () => {
    fc.assert(
      fc.property(fc.constantFrom(...APPLICATION_STATUSES), (status) => {
        expect(isValidTransition(status, status)).toBe(false);
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// Terminal Status Properties
// ---------------------------------------------------------------------------

describe("assertNotTerminal (property-based)", () => {
  it("assertNotTerminal throws iff status is in TERMINAL_STATUSES", () => {
    fc.assert(
      fc.property(fc.constantFrom(...APPLICATION_STATUSES), (status) => {
        if (TERMINAL_STATUSES.includes(status)) {
          expect(() => assertNotTerminal(status)).toThrow();
        } else {
          expect(() => assertNotTerminal(status)).not.toThrow();
        }
      }),
    );
  });

  it("assertNotTerminal never throws for non-terminal statuses", () => {
    fc.assert(
      fc.property(fc.constantFrom(...APPLICATION_STATUSES), (status) => {
        if (!TERMINAL_STATUSES.includes(status)) {
          expect(() => assertNotTerminal(status)).not.toThrow();
        }
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// canApprove Properties
// ---------------------------------------------------------------------------

describe("canApprove (property-based)", () => {
  it("if status is terminal, canApprove(status, true).allowed is false", () => {
    for (const status of TERMINAL_STATUSES) {
      expect(canApprove(status, true).allowed).toBe(false);
    }
  });

  it("if agreesToPrinciples is false, allowed is always false", () => {
    fc.assert(
      fc.property(fc.constantFrom(...APPLICATION_STATUSES), (status) => {
        expect(canApprove(status, false).allowed).toBe(false);
      }),
    );
  });

  it("if agreesToPrinciples is null, allowed is always false", () => {
    fc.assert(
      fc.property(fc.constantFrom(...APPLICATION_STATUSES), (status) => {
        expect(canApprove(status, null).allowed).toBe(false);
      }),
    );
  });

  it("if allowed is true, status must be in valid transition states to approved", () => {
    fc.assert(
      fc.property(fc.constantFrom(...APPLICATION_STATUSES), (status) => {
        const result = canApprove(status, true);
        if (result.allowed) {
          expect(isValidTransition(status, "approved")).toBe(true);
        }
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// Consistency Properties
// ---------------------------------------------------------------------------

describe("canSendInterviewInvite and canMarkInterviewComplete consistency (property-based)", () => {
  it('canSendInterviewInvite(s).allowed iff isValidTransition(s, "invite_sent") is true', () => {
    fc.assert(
      fc.property(fc.constantFrom(...APPLICATION_STATUSES), (status) => {
        const result = canSendInterviewInvite(status);
        expect(result.allowed).toBe(isValidTransition(status, "invite_sent"));
      }),
    );
  });

  it('canMarkInterviewComplete(s).allowed iff isValidTransition(s, "interviewed") is true', () => {
    fc.assert(
      fc.property(fc.constantFrom(...APPLICATION_STATUSES), (status) => {
        const result = canMarkInterviewComplete(status);
        expect(result.allowed).toBe(isValidTransition(status, "interviewed"));
      }),
    );
  });
});
