import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  assertValidSignupTransition,
  isValidSignupTransition,
  SHIFT_SIGNUP_STATUSES,
  TERMINAL_SIGNUP_STATUSES,
} from "./shift-signup";

// ---------------------------------------------------------------------------
// Terminal Status Properties
// ---------------------------------------------------------------------------

describe("Shift signup terminal statuses (property-based)", () => {
  it('"completed" is terminal: isValidSignupTransition("completed", any_non_self) is always false', () => {
    fc.assert(
      fc.property(fc.constantFrom(...SHIFT_SIGNUP_STATUSES), (to) => {
        fc.pre(to !== "completed");
        expect(isValidSignupTransition("completed", to)).toBe(false);
      }),
    );
  });

  it('"no_show" is terminal: isValidSignupTransition("no_show", any_non_self) is always false', () => {
    fc.assert(
      fc.property(fc.constantFrom(...SHIFT_SIGNUP_STATUSES), (to) => {
        fc.pre(to !== "no_show");
        expect(isValidSignupTransition("no_show", to)).toBe(false);
      }),
    );
  });

  it("all TERMINAL_SIGNUP_STATUSES have no valid outgoing transitions to different statuses", () => {
    for (const terminal of TERMINAL_SIGNUP_STATUSES) {
      for (const other of SHIFT_SIGNUP_STATUSES) {
        if (other !== terminal) {
          expect(isValidSignupTransition(terminal, other)).toBe(false);
        }
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Valid Transition Consistency
// ---------------------------------------------------------------------------

describe("assertValidSignupTransition consistency (property-based)", () => {
  it("assertValidSignupTransition throws iff isValidSignupTransition is false", () => {
    fc.assert(
      fc.property(fc.constantFrom(...SHIFT_SIGNUP_STATUSES), fc.constantFrom(...SHIFT_SIGNUP_STATUSES), (from, to) => {
        const valid = isValidSignupTransition(from, to);
        if (valid) {
          expect(() => assertValidSignupTransition(from, to)).not.toThrow();
        } else {
          expect(() => assertValidSignupTransition(from, to)).toThrow();
        }
      }),
    );
  });

  it("signed_up → confirmed is always valid", () => {
    expect(isValidSignupTransition("signed_up", "confirmed")).toBe(true);
  });

  it("signed_up → no_show is always valid", () => {
    expect(isValidSignupTransition("signed_up", "no_show")).toBe(true);
  });

  it("confirmed → completed is always valid", () => {
    expect(isValidSignupTransition("confirmed", "completed")).toBe(true);
  });

  it("confirmed → no_show is always valid", () => {
    expect(isValidSignupTransition("confirmed", "no_show")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Irreversibility
// ---------------------------------------------------------------------------

describe("Shift signup irreversibility (property-based)", () => {
  it('once completed, cannot go back to signed_up: isValidSignupTransition("completed", "signed_up") is false', () => {
    expect(isValidSignupTransition("completed", "signed_up")).toBe(false);
  });

  it('once completed, cannot go to no_show: isValidSignupTransition("completed", "no_show") is false', () => {
    expect(isValidSignupTransition("completed", "no_show")).toBe(false);
  });

  it("once in a terminal state, no further transitions are possible to any status", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...TERMINAL_SIGNUP_STATUSES),
        fc.constantFrom(...SHIFT_SIGNUP_STATUSES),
        (from, to) => {
          fc.pre(from !== to);
          expect(isValidSignupTransition(from, to)).toBe(false);
        },
      ),
    );
  });
});

// ---------------------------------------------------------------------------
// No Self-Transitions
// ---------------------------------------------------------------------------

describe("No self-transitions (property-based)", () => {
  it("isValidSignupTransition(s, s) is false for all statuses", () => {
    fc.assert(
      fc.property(fc.constantFrom(...SHIFT_SIGNUP_STATUSES), (status) => {
        expect(isValidSignupTransition(status, status)).toBe(false);
      }),
    );
  });
});
