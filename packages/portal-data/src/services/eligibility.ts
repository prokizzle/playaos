import type { TierEligibilityRule } from "../contracts/tier-eligibility-rule";

/**
 * Inputs for tier-eligibility evaluation.
 *
 * `profile` holds merged profile + member_camp_years fields. `commitments` maps
 * commitment name → its scalar value (number or boolean). `addOns` contains the
 * ids of add-ons the member has `status='purchased'` for.
 */
export interface EligibilityContext {
  profile: Record<string, unknown>;
  commitments: Record<string, number | boolean>;
  addOns: Set<string>;
}

export interface BlockingRule {
  rule: TierEligibilityRule;
  reason: string;
}

export interface EligibilityResult {
  eligible: boolean;
  blockingRules: BlockingRule[];
}

/**
 * Evaluate every rule against the context. Returns `eligible: true` only when
 * every rule passes; otherwise lists ALL failing rules in `blockingRules`
 * (not just the first), so the UI can surface every reason at once.
 */
export function evaluateEligibility(rules: TierEligibilityRule[], ctx: EligibilityContext): EligibilityResult {
  const blockingRules: BlockingRule[] = [];
  for (const rule of rules) {
    if (!evaluateRule(rule, ctx)) {
      blockingRules.push({ rule, reason: humanReason(rule) });
    }
  }
  return { eligible: blockingRules.length === 0, blockingRules };
}

/**
 * Evaluate a single rule against the context.
 *
 * Fail-closed semantics: any rule that references a missing profile field,
 * missing commitment, or whose value type mismatches the rule's expected type
 * returns `false`. A blocked tier is the safer default than mistakenly
 * granting eligibility based on absent data. Unknown ops (which Zod should
 * have rejected at parse time, but defense-in-depth + V2-future-proofing)
 * also fail closed.
 */
export function evaluateRule(rule: TierEligibilityRule, ctx: EligibilityContext): boolean {
  switch (rule.source) {
    case "profile": {
      const value = ctx.profile[rule.field];
      if (value === undefined) return false;
      switch (rule.op) {
        case "eq":
          return value === rule.value;
        case "neq":
          return value !== rule.value;
        case "in":
          return Array.isArray(rule.value) && rule.value.includes(value);
        case "not_in":
          return Array.isArray(rule.value) && !rule.value.includes(value);
        default:
          return false;
      }
    }
    case "commitment": {
      const value = ctx.commitments[rule.field];
      if (value === undefined) return false;
      if (typeof value !== typeof rule.value) return false;
      switch (rule.op) {
        case "eq":
          return value === rule.value;
        case "neq":
          return value !== rule.value;
        case ">=":
          return typeof value === "number" && typeof rule.value === "number" && value >= rule.value;
        case "<=":
          return typeof value === "number" && typeof rule.value === "number" && value <= rule.value;
        default:
          return false;
      }
    }
    case "add_on": {
      switch (rule.op) {
        case "purchased":
          return ctx.addOns.has(rule.addOnId);
        case "not_purchased":
          return !ctx.addOns.has(rule.addOnId);
        case "any_purchased":
          return rule.addOnIds.some((id) => ctx.addOns.has(id));
        default:
          return false;
      }
    }
  }
}

/**
 * Best-effort English description of a rule for UI display. Slice 3 will
 * enrich this with commitment/add-on display names; for now the field id or
 * uuid is shown verbatim.
 */
export function humanReason(rule: TierEligibilityRule): string {
  switch (rule.source) {
    case "profile":
      return `Requires ${rule.field} ${rule.op} ${JSON.stringify(rule.value)}`;
    case "commitment":
      return `Requires ${rule.field} ${rule.op} ${rule.value}`;
    case "add_on":
      switch (rule.op) {
        case "purchased":
          return `Requires add-on ${rule.addOnId}`;
        case "not_purchased":
          return `Must NOT have add-on ${rule.addOnId}`;
        case "any_purchased":
          return `Requires any of add-ons ${rule.addOnIds.join(", ")}`;
      }
  }
}
