import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  assertValidPaymentAmount,
  assertValidRvAmperage,
  canActivateMember,
  getNextPaymentStatuses,
  getRequiredDuesTypes,
  getRvDuesType,
  hasMetDuesRequirements,
  isTerminalPaymentStatus,
  isValidPaymentTransition,
  PAYMENT_STATUSES,
  PAYMENT_TRANSITIONS,
} from "./dues";

// ---------------------------------------------------------------------------
// Payment State Machine
// ---------------------------------------------------------------------------

describe("Payment state machine (property-based)", () => {
  it('"refunded" is always a terminal status', () => {
    expect(isTerminalPaymentStatus("refunded")).toBe(true);
  });

  it('"pending" is never a terminal status', () => {
    expect(isTerminalPaymentStatus("pending")).toBe(false);
  });

  it("isTerminalPaymentStatus iff getNextPaymentStatuses returns empty array", () => {
    fc.assert(
      fc.property(fc.constantFrom(...PAYMENT_STATUSES), (status) => {
        expect(isTerminalPaymentStatus(status)).toBe(getNextPaymentStatuses(status).length === 0);
      }),
    );
  });

  it("if status is terminal, isValidPaymentTransition(s, other) is false for any different status", () => {
    fc.assert(
      fc.property(fc.constantFrom(...PAYMENT_STATUSES), fc.constantFrom(...PAYMENT_STATUSES), (from, to) => {
        if (isTerminalPaymentStatus(from) && from !== to) {
          expect(isValidPaymentTransition(from, to)).toBe(false);
        }
      }),
    );
  });

  it("isValidPaymentTransition(from, to) is true when to is in getNextPaymentStatuses(from)", () => {
    fc.assert(
      fc.property(fc.constantFrom(...PAYMENT_STATUSES), (from) => {
        const nexts = getNextPaymentStatuses(from);
        for (const to of nexts) {
          expect(isValidPaymentTransition(from, to)).toBe(true);
        }
      }),
    );
  });

  it("isValidPaymentTransition(s, s) is always true (self-transition)", () => {
    fc.assert(
      fc.property(fc.constantFrom(...PAYMENT_STATUSES), (status) => {
        expect(isValidPaymentTransition(status, status)).toBe(true);
      }),
    );
  });

  it("PAYMENT_TRANSITIONS keys cover all PAYMENT_STATUSES", () => {
    for (const status of PAYMENT_STATUSES) {
      expect(Array.isArray(PAYMENT_TRANSITIONS[status])).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// RV Amperage
// ---------------------------------------------------------------------------

describe("RV amperage contracts (property-based)", () => {
  it("assertValidRvAmperage(30) never throws", () => {
    expect(() => assertValidRvAmperage(30)).not.toThrow();
  });

  it("assertValidRvAmperage(50) never throws", () => {
    expect(() => assertValidRvAmperage(50)).not.toThrow();
  });

  it("assertValidRvAmperage throws for any integer not in {30, 50}", () => {
    fc.assert(
      fc.property(fc.integer({ min: -1000, max: 1000 }), (n) => {
        fc.pre(n !== 30 && n !== 50);
        expect(() => assertValidRvAmperage(n)).toThrow();
      }),
    );
  });

  it('getRvDuesType(30) always returns "rv_30amp"', () => {
    expect(getRvDuesType(30)).toBe("rv_30amp");
  });

  it('getRvDuesType(50) always returns "rv_50amp"', () => {
    expect(getRvDuesType(50)).toBe("rv_50amp");
  });
});

// ---------------------------------------------------------------------------
// Payment Amount Validation
// ---------------------------------------------------------------------------

describe("Payment amount validation (property-based)", () => {
  it("assertValidPaymentAmount never throws for amounts in (0, 100000]", () => {
    fc.assert(
      fc.property(fc.float({ min: Math.fround(0.01), max: Math.fround(100000), noNaN: true }), (amount) => {
        fc.pre(amount > 0 && amount <= 100000);
        expect(() => assertValidPaymentAmount(amount)).not.toThrow();
      }),
    );
  });

  it("assertValidPaymentAmount always throws for amounts <= 0", () => {
    fc.assert(
      fc.property(fc.float({ max: 0, noNaN: true }), (amount) => {
        fc.pre(amount <= 0);
        expect(() => assertValidPaymentAmount(amount)).toThrow();
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// getRequiredDuesTypes
// ---------------------------------------------------------------------------

describe("getRequiredDuesTypes (property-based)", () => {
  it('always includes "base_dues"', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.constantFrom(30 as const, 50 as const, null), (ownsRv, rvAmperage) => {
        const result = getRequiredDuesTypes(ownsRv, rvAmperage);
        expect(result).toContain("base_dues");
      }),
    );
  });

  it('when ownsRv is false, returns exactly ["base_dues"]', () => {
    fc.assert(
      fc.property(fc.constantFrom(30 as const, 50 as const, null), (rvAmperage) => {
        const result = getRequiredDuesTypes(false, rvAmperage);
        expect(result).toEqual(["base_dues"]);
      }),
    );
  });

  it('when ownsRv=true and rvAmperage=30, includes "rv_30amp"', () => {
    const result = getRequiredDuesTypes(true, 30);
    expect(result).toContain("rv_30amp");
  });

  it('when ownsRv=true and rvAmperage=50, includes "rv_50amp"', () => {
    const result = getRequiredDuesTypes(true, 50);
    expect(result).toContain("rv_50amp");
  });

  it("length is always 1 or 2", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.constantFrom(30 as const, 50 as const, null), (ownsRv, rvAmperage) => {
        const result = getRequiredDuesTypes(ownsRv, rvAmperage);
        expect(result.length).toBeGreaterThanOrEqual(1);
        expect(result.length).toBeLessThanOrEqual(2);
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// hasMetDuesRequirements
// ---------------------------------------------------------------------------

describe("hasMetDuesRequirements (property-based)", () => {
  it("met === (missing.length === 0) — always consistent", () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.constantFrom(30 as const, 50 as const, null),
        fc.boolean(),
        fc.boolean(),
        (ownsRv, rvAmperage, hasPaidBaseDues, hasPaidRvDues) => {
          const result = hasMetDuesRequirements(ownsRv, rvAmperage, hasPaidBaseDues, hasPaidRvDues);
          expect(result.met).toBe(result.missing.length === 0);
        },
      ),
    );
  });

  it('if hasPaidBaseDues is false, "base_dues" is always in missing', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.constantFrom(30 as const, 50 as const, null),
        fc.boolean(),
        (ownsRv, rvAmperage, hasPaidRvDues) => {
          const result = hasMetDuesRequirements(ownsRv, rvAmperage, false, hasPaidRvDues);
          expect(result.missing).toContain("base_dues");
        },
      ),
    );
  });

  it("if met is true, missing is empty array", () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.constantFrom(30 as const, 50 as const, null),
        fc.boolean(),
        fc.boolean(),
        (ownsRv, rvAmperage, hasPaidBaseDues, hasPaidRvDues) => {
          const result = hasMetDuesRequirements(ownsRv, rvAmperage, hasPaidBaseDues, hasPaidRvDues);
          if (result.met) {
            expect(result.missing).toEqual([]);
          }
        },
      ),
    );
  });
});

// ---------------------------------------------------------------------------
// canActivateMember
// ---------------------------------------------------------------------------

describe("canActivateMember (property-based)", () => {
  it('if profileStatus !== "approved", allowed is always false', () => {
    fc.assert(
      fc.property(
        fc.string(),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (profileStatus, hasPaidBaseDues, ownsRv, hasPaidRvDues) => {
          fc.pre(profileStatus !== "approved");
          const result = canActivateMember(profileStatus, hasPaidBaseDues, ownsRv, hasPaidRvDues);
          expect(result.allowed).toBe(false);
        },
      ),
    );
  });

  it("if allowed is true, profileStatus must be approved AND hasPaidBaseDues must be true", () => {
    fc.assert(
      fc.property(
        fc.string(),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (profileStatus, hasPaidBaseDues, ownsRv, hasPaidRvDues) => {
          const result = canActivateMember(profileStatus, hasPaidBaseDues, ownsRv, hasPaidRvDues);
          if (result.allowed) {
            expect(profileStatus).toBe("approved");
            expect(hasPaidBaseDues).toBe(true);
          }
        },
      ),
    );
  });
});
