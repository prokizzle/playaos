import type { EligibilityContext } from "@playa-os/portal-data/services/eligibility";
import { describe, expect, it } from "vitest";

import type { DuesTierInfo } from "@/lib/content";

import { buildBlockedTiers, type TierRuleRow } from "./eligibility";

const tier = (id: string): DuesTierInfo => ({
  id,
  name: id,
  amount: 100,
  guideline: "",
  description: "",
});

const ctx = (overrides: Partial<EligibilityContext> = {}): EligibilityContext => ({
  profile: {},
  commitments: {},
  addOns: new Set(),
  ...overrides,
});

const noLookups = { commitments: [], addOns: [] };

describe("buildBlockedTiers", () => {
  it("does not block a tier whose rules all pass", () => {
    const rules: TierRuleRow["eligibilityRules"] = [{ source: "commitment", field: "nights", op: ">=", value: 3 }];
    const tierRuleRows: TierRuleRow[] = [{ id: "t1", name: "plus", eligibilityRules: rules }];

    const blocked = buildBlockedTiers([tier("plus")], tierRuleRows, ctx({ commitments: { nights: 5 } }), noLookups);

    expect(blocked.plus).toBeUndefined();
  });

  it("blocks a tier with a failing rule and includes the enriched reason", () => {
    const tierRuleRows: TierRuleRow[] = [
      {
        id: "t1",
        name: "plus",
        eligibilityRules: [{ source: "commitment", field: "nights", op: ">=", value: 7 }],
      },
    ];

    const blocked = buildBlockedTiers([tier("plus")], tierRuleRows, ctx({ commitments: { nights: 2 } }), {
      commitments: [{ name: "nights", displayName: "Nights on Playa" }],
      addOns: [],
    });

    expect(blocked.plus).toBeDefined();
    expect(blocked.plus.reasons).toEqual(["Requires Nights on Playa >= 7"]);
  });

  it("treats a tier with no rules as eligible", () => {
    const tierRuleRows: TierRuleRow[] = [{ id: "t1", name: "basic", eligibilityRules: [] }];

    const blocked = buildBlockedTiers([tier("basic")], tierRuleRows, ctx(), noLookups);

    expect(blocked.basic).toBeUndefined();
  });

  it("treats a tier with no rule row as eligible", () => {
    const blocked = buildBlockedTiers([tier("basic")], [], ctx(), noLookups);
    expect(blocked).toEqual({});
  });
});
