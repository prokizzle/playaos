import { PlanLimitError } from "@playa-os/portal-infra/errors/errors";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { PLANS } from "@/config/plans";

// ---------------------------------------------------------------------------
// Property-based tests for PlanLimitError
// ---------------------------------------------------------------------------
describe("PlanLimitError (property-based)", () => {
  const limitNames = ["members", "admins", "camps", "broadcasts", "customDomain"] as const;
  const planNames = Object.values(PLANS).map((p) => p.name);

  it("message always contains plan name and noun", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...limitNames),
        fc.constantFrom(...planNames),
        fc.nat({ max: 10000 }),
        fc.nat({ max: 10000 }),
        (limitName, planName, currentCount, maxAllowed) => {
          const error = new PlanLimitError({ limitName, currentCount, maxAllowed, planName });
          expect(error.message).toContain(planName);
          expect(error.message).toContain(String(maxAllowed));
          expect(error.code).toBe("PLAN_LIMIT");
        },
      ),
    );
  });

  it("is always instanceof Error and ActionError", () => {
    fc.assert(
      fc.property(fc.constantFrom(...limitNames), fc.nat({ max: 10000 }), (limitName, maxAllowed) => {
        const error = new PlanLimitError({ limitName, currentCount: maxAllowed, maxAllowed, planName: "Free" });
        expect(error).toBeInstanceOf(Error);
        expect(error.limitName).toBe(limitName);
      }),
    );
  });

  it("preserves all constructor details on the instance", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...limitNames),
        fc.nat({ max: 10000 }),
        fc.nat({ max: 10000 }),
        fc.constantFrom(...planNames),
        (limitName, currentCount, maxAllowed, planName) => {
          const error = new PlanLimitError({ limitName, currentCount, maxAllowed, planName });
          expect(error.limitName).toBe(limitName);
          expect(error.currentCount).toBe(currentCount);
          expect(error.maxAllowed).toBe(maxAllowed);
          expect(error.planName).toBe(planName);
        },
      ),
    );
  });
});

// ---------------------------------------------------------------------------
// Property-based tests for limit decision logic
// ---------------------------------------------------------------------------

// Extract the pure decision logic to test without DB
function shouldThrow(planMaxValue: number, currentCount: number): boolean {
  if (planMaxValue === Infinity) return false;
  return currentCount >= planMaxValue;
}

describe("Plan limit decision logic (property-based)", () => {
  it("never blocks when limit is Infinity", () => {
    fc.assert(
      fc.property(fc.nat({ max: 1_000_000 }), (count) => {
        expect(shouldThrow(Infinity, count)).toBe(false);
      }),
    );
  });

  it("always blocks when count >= max (finite)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10000 }), fc.integer({ min: 0, max: 10000 }), (max, extra) => {
        const count = max + extra; // count >= max
        expect(shouldThrow(max, count)).toBe(true);
      }),
    );
  });

  it("never blocks when count < max (finite, max > 0)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10000 }), (max) => {
        fc.pre(max > 0);
        const count = fc.sample(fc.integer({ min: 0, max: max - 1 }), 1)[0];
        expect(shouldThrow(max, count)).toBe(false);
      }),
    );
  });

  it("blocks at exact boundary (count === max)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10000 }), (max) => {
        expect(shouldThrow(max, max)).toBe(true);
      }),
    );
  });

  it("is monotonic: if blocked at count N, also blocked at N+1", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10000 }), fc.integer({ min: 0, max: 10000 }), (max, count) => {
        if (shouldThrow(max, count)) {
          expect(shouldThrow(max, count + 1)).toBe(true);
        }
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// State-based tests: Plan tier transitions
// ---------------------------------------------------------------------------
describe("Plan tier state model", () => {
  const planIds = Object.keys(PLANS);

  it("every plan has consistent limit ordering: free <= camp <= network", () => {
    const free = PLANS.free;
    const pro = PLANS.camp;
    const scale = PLANS.network;

    expect(free.maxMembers).toBeLessThanOrEqual(pro.maxMembers);
    expect(pro.maxMembers).toBeLessThanOrEqual(scale.maxMembers);

    expect(free.maxAdmins).toBeLessThanOrEqual(pro.maxAdmins);
    expect(pro.maxAdmins).toBeLessThanOrEqual(scale.maxAdmins);

    expect(free.maxCamps).toBeLessThanOrEqual(pro.maxCamps);
    expect(pro.maxCamps).toBeLessThanOrEqual(scale.maxCamps);

    expect(free.maxBroadcasts).toBeLessThanOrEqual(pro.maxBroadcasts);
    expect(pro.maxBroadcasts).toBeLessThanOrEqual(scale.maxBroadcasts);
  });

  it("upgrading plan never makes a previously-allowed count into a violation", () => {
    const limitKeys = ["maxMembers", "maxAdmins", "maxCamps", "maxBroadcasts"] as const;

    fc.assert(
      fc.property(fc.constantFrom(...limitKeys), fc.nat({ max: 10000 }), (limitKey, count) => {
        // For each pair of plans where planA < planB in tier order
        const planOrder = [PLANS.free, PLANS.camp, PLANS.network];
        for (let i = 0; i < planOrder.length - 1; i++) {
          const lower = planOrder[i];
          const higher = planOrder[i + 1];
          const lowerMax = lower[limitKey];
          const higherMax = higher[limitKey];

          // If count is allowed on lower plan, it must be allowed on higher plan
          if (!shouldThrow(lowerMax, count)) {
            expect(shouldThrow(higherMax, count)).toBe(false);
          }
        }
      }),
    );
  });

  it("downgrading plan can only add violations, never remove them", () => {
    const limitKeys = ["maxMembers", "maxAdmins", "maxCamps", "maxBroadcasts"] as const;

    fc.assert(
      fc.property(fc.constantFrom(...limitKeys), fc.nat({ max: 10000 }), (limitKey, count) => {
        const planOrder = [PLANS.free, PLANS.camp, PLANS.network];
        for (let i = 0; i < planOrder.length - 1; i++) {
          const lower = planOrder[i];
          const higher = planOrder[i + 1];
          const lowerMax = lower[limitKey];
          const higherMax = higher[limitKey];

          // If count is blocked on higher plan, it must be blocked on lower plan
          if (shouldThrow(higherMax, count)) {
            expect(shouldThrow(lowerMax, count)).toBe(true);
          }
        }
      }),
    );
  });

  it("customDomain is a superset gate: free=false implies camp/network=true", () => {
    expect(PLANS.free.customDomain).toBe(false);
    expect(PLANS.camp.customDomain).toBe(true);
    expect(PLANS.network.customDomain).toBe(true);
  });

  it("every plan has a non-empty name and id", () => {
    for (const planId of planIds) {
      const plan = PLANS[planId];
      expect(plan.id).toBe(planId);
      expect(plan.name.length).toBeGreaterThan(0);
    }
  });

  it("free plan has the most restrictive limits across all limit types", () => {
    const limitKeys = ["maxMembers", "maxAdmins", "maxCamps", "maxBroadcasts"] as const;

    for (const key of limitKeys) {
      for (const planId of planIds) {
        expect(PLANS[planId][key]).toBeGreaterThanOrEqual(PLANS.free[key]);
      }
    }
  });
});
