import type { TierEligibilityRule } from "@playa-os/portal-data/contracts/tier-eligibility-rule";
import {
  type EligibilityContext,
  enrichHumanReason,
  evaluateEligibility,
} from "@playa-os/portal-data/services/eligibility";

import type { DuesTierInfo } from "@/lib/content";

/** A `fee_tiers` row carrying only the fields the eligibility loop reads. */
export interface TierRuleRow {
  id: string;
  name: string;
  eligibilityRules: unknown;
}

/** Display-name lookups for {@link enrichHumanReason}. */
export interface ReasonLookups {
  commitments: ReadonlyArray<{ name: string; displayName: string }>;
  addOns: ReadonlyArray<{ id: string; displayName: string }>;
}

/**
 * For every active tier, evaluate its eligibility rules against `ctx` and
 * return the blocked ones keyed by tier id with enriched human reasons.
 *
 * Tiers NOT present in the returned map are eligible. Rules are looked up by
 * tier NAME because `DuesTierInfo.id === feeTiers.name` (the value `getDuesTiers`
 * exposes), so `tierRuleRows` is keyed by `name`.
 */
export function buildBlockedTiers(
  duesTiers: DuesTierInfo[],
  tierRuleRows: TierRuleRow[],
  ctx: EligibilityContext,
  lookups: ReasonLookups,
): Record<string, { reasons: string[] }> {
  // Build (tier.name → rules) so we can look up rules using the same `id` that
  // getDuesTiers exposes (DuesTierInfo.id === feeTiers.name).
  const rulesByTierName = new Map<string, TierEligibilityRule[]>();
  for (const row of tierRuleRows) {
    rulesByTierName.set(row.name, (row.eligibilityRules as TierEligibilityRule[]) ?? []);
  }

  const blockedTiers: Record<string, { reasons: string[] }> = {};
  for (const tier of duesTiers) {
    const rules = rulesByTierName.get(tier.id) ?? [];
    const { eligible, blockingRules } = evaluateEligibility(rules, ctx);
    if (!eligible) {
      blockedTiers[tier.id] = {
        reasons: blockingRules.map((b) => enrichHumanReason(b.rule, lookups)),
      };
    }
  }
  return blockedTiers;
}
