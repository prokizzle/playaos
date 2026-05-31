import { describe, expect, it } from "vitest";

import type { TierEligibilityRule } from "../contracts/tier-eligibility-rule";
import {
  type EligibilityContext,
  enrichHumanReason,
  evaluateEligibility,
  evaluateRule,
  humanReason,
} from "./eligibility";

function ctx(overrides: Partial<EligibilityContext> = {}): EligibilityContext {
  return { profile: {}, commitments: {}, addOns: new Set(), ...overrides };
}

describe("evaluateRule — profile source", () => {
  it("eq passes when profile field equals rule value", () => {
    const rule: TierEligibilityRule = { source: "profile", field: "membershipTier", op: "eq", value: "founder" };
    expect(evaluateRule(rule, ctx({ profile: { membershipTier: "founder" } }))).toBe(true);
  });

  it("eq fails when profile field differs from rule value", () => {
    const rule: TierEligibilityRule = { source: "profile", field: "membershipTier", op: "eq", value: "founder" };
    expect(evaluateRule(rule, ctx({ profile: { membershipTier: "regular" } }))).toBe(false);
  });

  it("neq passes when profile field differs from rule value", () => {
    const rule: TierEligibilityRule = { source: "profile", field: "membershipTier", op: "neq", value: "founder" };
    expect(evaluateRule(rule, ctx({ profile: { membershipTier: "regular" } }))).toBe(true);
  });

  it("neq fails when profile field equals rule value", () => {
    const rule: TierEligibilityRule = { source: "profile", field: "membershipTier", op: "neq", value: "founder" };
    expect(evaluateRule(rule, ctx({ profile: { membershipTier: "founder" } }))).toBe(false);
  });

  it("in passes when profile field is in rule value array", () => {
    const rule: TierEligibilityRule = {
      source: "profile",
      field: "role",
      op: "in",
      value: ["lead", "coordinator"],
    };
    expect(evaluateRule(rule, ctx({ profile: { role: "lead" } }))).toBe(true);
  });

  it("in fails when profile field is not in rule value array", () => {
    const rule: TierEligibilityRule = {
      source: "profile",
      field: "role",
      op: "in",
      value: ["lead", "coordinator"],
    };
    expect(evaluateRule(rule, ctx({ profile: { role: "member" } }))).toBe(false);
  });

  it("not_in passes when profile field is not in rule value array", () => {
    const rule: TierEligibilityRule = {
      source: "profile",
      field: "role",
      op: "not_in",
      value: ["banned", "suspended"],
    };
    expect(evaluateRule(rule, ctx({ profile: { role: "member" } }))).toBe(true);
  });

  it("not_in fails when profile field is in rule value array", () => {
    const rule: TierEligibilityRule = {
      source: "profile",
      field: "role",
      op: "not_in",
      value: ["banned", "suspended"],
    };
    expect(evaluateRule(rule, ctx({ profile: { role: "banned" } }))).toBe(false);
  });

  it("fails closed when profile field is missing", () => {
    const rule: TierEligibilityRule = { source: "profile", field: "membershipTier", op: "eq", value: "founder" };
    expect(evaluateRule(rule, ctx({ profile: {} }))).toBe(false);
  });
});

describe("evaluateRule — commitment source", () => {
  it(">= passes when commitment value meets threshold", () => {
    const rule: TierEligibilityRule = { source: "commitment", field: "shiftHours", op: ">=", value: 10 };
    expect(evaluateRule(rule, ctx({ commitments: { shiftHours: 12 } }))).toBe(true);
  });

  it(">= fails when commitment value below threshold", () => {
    const rule: TierEligibilityRule = { source: "commitment", field: "shiftHours", op: ">=", value: 10 };
    expect(evaluateRule(rule, ctx({ commitments: { shiftHours: 8 } }))).toBe(false);
  });

  it("<= passes when commitment value meets ceiling", () => {
    const rule: TierEligibilityRule = { source: "commitment", field: "rvSlots", op: "<=", value: 2 };
    expect(evaluateRule(rule, ctx({ commitments: { rvSlots: 2 } }))).toBe(true);
  });

  it("<= fails when commitment value above ceiling", () => {
    const rule: TierEligibilityRule = { source: "commitment", field: "rvSlots", op: "<=", value: 2 };
    expect(evaluateRule(rule, ctx({ commitments: { rvSlots: 3 } }))).toBe(false);
  });

  it("eq passes for integer commitment", () => {
    const rule: TierEligibilityRule = { source: "commitment", field: "shiftHours", op: "eq", value: 10 };
    expect(evaluateRule(rule, ctx({ commitments: { shiftHours: 10 } }))).toBe(true);
  });

  it("eq passes for boolean commitment", () => {
    const rule: TierEligibilityRule = { source: "commitment", field: "earlyArrival", op: "eq", value: true };
    expect(evaluateRule(rule, ctx({ commitments: { earlyArrival: true } }))).toBe(true);
  });

  it("neq passes for integer commitment", () => {
    const rule: TierEligibilityRule = { source: "commitment", field: "shiftHours", op: "neq", value: 10 };
    expect(evaluateRule(rule, ctx({ commitments: { shiftHours: 8 } }))).toBe(true);
  });

  it("fails closed when commitment field is missing", () => {
    const rule: TierEligibilityRule = { source: "commitment", field: "shiftHours", op: ">=", value: 10 };
    expect(evaluateRule(rule, ctx({ commitments: {} }))).toBe(false);
  });

  it("fails closed on type mismatch — rule expects number, value is boolean", () => {
    const rule: TierEligibilityRule = { source: "commitment", field: "shiftHours", op: "eq", value: 10 };
    expect(evaluateRule(rule, ctx({ commitments: { shiftHours: true } }))).toBe(false);
  });

  it("fails closed on type mismatch — rule expects boolean, value is number", () => {
    const rule: TierEligibilityRule = { source: "commitment", field: "earlyArrival", op: "eq", value: true };
    expect(evaluateRule(rule, ctx({ commitments: { earlyArrival: 1 } }))).toBe(false);
  });

  it("fails closed when >= is used with boolean value", () => {
    const rule: TierEligibilityRule = { source: "commitment", field: "flag", op: ">=", value: 1 };
    expect(evaluateRule(rule, ctx({ commitments: { flag: true } }))).toBe(false);
  });
});

describe("evaluateRule — add_on source", () => {
  const ADD_ON_A = "11111111-1111-1111-1111-111111111111";
  const ADD_ON_B = "22222222-2222-2222-2222-222222222222";
  const ADD_ON_C = "33333333-3333-3333-3333-333333333333";

  it("purchased passes when add-on id is in set", () => {
    const rule: TierEligibilityRule = { source: "add_on", addOnId: ADD_ON_A, op: "purchased" };
    expect(evaluateRule(rule, ctx({ addOns: new Set([ADD_ON_A]) }))).toBe(true);
  });

  it("purchased fails when add-on id is not in set", () => {
    const rule: TierEligibilityRule = { source: "add_on", addOnId: ADD_ON_A, op: "purchased" };
    expect(evaluateRule(rule, ctx({ addOns: new Set([ADD_ON_B]) }))).toBe(false);
  });

  it("not_purchased passes when add-on id is not in set", () => {
    const rule: TierEligibilityRule = { source: "add_on", addOnId: ADD_ON_A, op: "not_purchased" };
    expect(evaluateRule(rule, ctx({ addOns: new Set([ADD_ON_B]) }))).toBe(true);
  });

  it("not_purchased fails when add-on id is in set", () => {
    const rule: TierEligibilityRule = { source: "add_on", addOnId: ADD_ON_A, op: "not_purchased" };
    expect(evaluateRule(rule, ctx({ addOns: new Set([ADD_ON_A]) }))).toBe(false);
  });

  it("any_purchased passes when at least one add-on id is in set", () => {
    const rule: TierEligibilityRule = {
      source: "add_on",
      addOnIds: [ADD_ON_A, ADD_ON_B, ADD_ON_C],
      op: "any_purchased",
    };
    expect(evaluateRule(rule, ctx({ addOns: new Set([ADD_ON_B]) }))).toBe(true);
  });

  it("any_purchased fails when no add-on id is in set", () => {
    const rule: TierEligibilityRule = {
      source: "add_on",
      addOnIds: [ADD_ON_A, ADD_ON_B],
      op: "any_purchased",
    };
    expect(evaluateRule(rule, ctx({ addOns: new Set([ADD_ON_C]) }))).toBe(false);
  });
});

describe("evaluateRule — unknown op (defense-in-depth fail-closed)", () => {
  // Zod rejects these at parse time, but the evaluator must also defend against
  // them in case a V2 rule type is added without updating the switch, or a
  // malformed rule slips past validation.
  it("profile rule with unknown op fails closed", () => {
    const rule = {
      source: "profile",
      field: "role",
      op: "lt",
      value: "member",
    } as unknown as TierEligibilityRule;
    expect(evaluateRule(rule, ctx({ profile: { role: "member" } }))).toBe(false);
  });

  it("commitment rule with unknown op fails closed", () => {
    const rule = {
      source: "commitment",
      field: "shiftHours",
      op: "in",
      value: 10,
    } as unknown as TierEligibilityRule;
    expect(evaluateRule(rule, ctx({ commitments: { shiftHours: 10 } }))).toBe(false);
  });

  it("add_on rule with unknown op fails closed (does not fall through to not_purchased)", () => {
    const rule = {
      source: "add_on",
      addOnId: "11111111-1111-1111-1111-111111111111",
      op: "refunded",
    } as unknown as TierEligibilityRule;
    expect(evaluateRule(rule, ctx({ addOns: new Set() }))).toBe(false);
  });
});

describe("evaluateEligibility", () => {
  it("returns eligible with empty rules", () => {
    expect(evaluateEligibility([], ctx())).toEqual({ eligible: true, blockingRules: [] });
  });

  it("returns eligible when single rule passes", () => {
    const rule: TierEligibilityRule = { source: "profile", field: "role", op: "eq", value: "member" };
    const result = evaluateEligibility([rule], ctx({ profile: { role: "member" } }));
    expect(result.eligible).toBe(true);
    expect(result.blockingRules).toEqual([]);
  });

  it("returns not eligible with one blocker when single rule fails", () => {
    const rule: TierEligibilityRule = { source: "profile", field: "role", op: "eq", value: "lead" };
    const result = evaluateEligibility([rule], ctx({ profile: { role: "member" } }));
    expect(result.eligible).toBe(false);
    expect(result.blockingRules).toHaveLength(1);
    expect(result.blockingRules[0]?.rule).toEqual(rule);
    expect(result.blockingRules[0]?.reason).toContain("role");
  });

  it("returns ALL failing rules as blockers, not just the first", () => {
    const rules: TierEligibilityRule[] = [
      { source: "profile", field: "role", op: "eq", value: "lead" },
      { source: "commitment", field: "shiftHours", op: ">=", value: 20 },
      { source: "profile", field: "active", op: "eq", value: true },
    ];
    const result = evaluateEligibility(
      rules,
      ctx({ profile: { role: "lead", active: false }, commitments: { shiftHours: 5 } }),
    );
    expect(result.eligible).toBe(false);
    expect(result.blockingRules).toHaveLength(2);
    expect(result.blockingRules.map((b) => b.rule)).toEqual([rules[1], rules[2]]);
  });
});

describe("humanReason", () => {
  it("formats profile eq rule", () => {
    expect(humanReason({ source: "profile", field: "role", op: "eq", value: "lead" })).toBe('Requires role eq "lead"');
  });

  it("formats profile in rule with array value", () => {
    expect(humanReason({ source: "profile", field: "role", op: "in", value: ["lead", "coordinator"] })).toBe(
      'Requires role in ["lead","coordinator"]',
    );
  });

  it("formats commitment rule", () => {
    expect(humanReason({ source: "commitment", field: "shiftHours", op: ">=", value: 10 })).toBe(
      "Requires shiftHours >= 10",
    );
  });

  it("formats add-on purchased rule", () => {
    expect(humanReason({ source: "add_on", addOnId: "11111111-1111-1111-1111-111111111111", op: "purchased" })).toBe(
      "Requires add-on 11111111-1111-1111-1111-111111111111",
    );
  });

  it("formats add-on not_purchased rule", () => {
    expect(
      humanReason({ source: "add_on", addOnId: "11111111-1111-1111-1111-111111111111", op: "not_purchased" }),
    ).toBe("Must NOT have add-on 11111111-1111-1111-1111-111111111111");
  });

  it("formats add-on any_purchased rule", () => {
    expect(
      humanReason({
        source: "add_on",
        addOnIds: ["11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"],
        op: "any_purchased",
      }),
    ).toBe("Requires any of add-ons 11111111-1111-1111-1111-111111111111, 22222222-2222-2222-2222-222222222222");
  });
});

describe("enrichHumanReason", () => {
  const ADD_ON_A = "11111111-1111-1111-1111-111111111111";
  const ADD_ON_B = "22222222-2222-2222-2222-222222222222";
  const ADD_ON_C = "33333333-3333-3333-3333-333333333333";

  const reasonCtx = {
    commitments: [
      { name: "shifts_committed", displayName: "Shifts committed" },
      { name: "early_arrival", displayName: "Early Arrival" },
    ],
    addOns: [
      { id: ADD_ON_A, displayName: "RV Pass" },
      { id: ADD_ON_B, displayName: "Meal Plan" },
      { id: ADD_ON_C, displayName: "Storage Locker" },
    ],
  };

  it("profile rule delegates to humanReason (no enrichment)", () => {
    const rule: TierEligibilityRule = { source: "profile", field: "role", op: "eq", value: "lead" };
    expect(enrichHumanReason(rule, reasonCtx)).toBe(humanReason(rule));
  });

  it("commitment rule with matching def uses displayName", () => {
    const rule: TierEligibilityRule = { source: "commitment", field: "shifts_committed", op: ">=", value: 6 };
    expect(enrichHumanReason(rule, reasonCtx)).toBe("Requires Shifts committed >= 6");
  });

  it("commitment rule with no matching def falls back to raw slug", () => {
    const rule: TierEligibilityRule = { source: "commitment", field: "shifts_committed", op: ">=", value: 6 };
    expect(enrichHumanReason(rule, { commitments: [], addOns: [] })).toBe("Requires shifts_committed >= 6");
  });

  it("add_on purchased with matching def uses displayName", () => {
    const rule: TierEligibilityRule = { source: "add_on", addOnId: ADD_ON_A, op: "purchased" };
    expect(enrichHumanReason(rule, reasonCtx)).toBe("Requires add-on: RV Pass");
  });

  it("add_on not_purchased with matching def uses displayName", () => {
    const rule: TierEligibilityRule = { source: "add_on", addOnId: ADD_ON_B, op: "not_purchased" };
    expect(enrichHumanReason(rule, reasonCtx)).toBe("Must NOT have add-on: Meal Plan");
  });

  it("add_on any_purchased with all matched uses displayNames", () => {
    const rule: TierEligibilityRule = {
      source: "add_on",
      addOnIds: [ADD_ON_A, ADD_ON_B, ADD_ON_C],
      op: "any_purchased",
    };
    expect(enrichHumanReason(rule, reasonCtx)).toBe("Requires any of: RV Pass, Meal Plan, Storage Locker");
  });

  it("add_on any_purchased with mixed match/missing uses displayName + uuid fallback", () => {
    const MISSING = "99999999-9999-9999-9999-999999999999";
    const rule: TierEligibilityRule = {
      source: "add_on",
      addOnIds: [ADD_ON_A, MISSING, ADD_ON_C],
      op: "any_purchased",
    };
    expect(enrichHumanReason(rule, reasonCtx)).toBe(`Requires any of: RV Pass, ${MISSING}, Storage Locker`);
  });
});
