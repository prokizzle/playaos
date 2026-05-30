import { z } from "zod";

export const PROFILE_EQUALITY_OPS = ["eq", "neq"] as const;
export const PROFILE_INCLUSION_OPS = ["in", "not_in"] as const;
export const PROFILE_OPS = [...PROFILE_EQUALITY_OPS, ...PROFILE_INCLUSION_OPS] as const;
export const COMPARISON_OPS = ["eq", "neq", ">=", "<="] as const;

// profile.eq/neq accepts any scalar; profile.in/not_in requires an array.
// Splitting the shape co-constrains op + value so a malformed rule is caught
// at parse time instead of misbehaving silently at evaluation time.
const profileEqualityRule = z.object({
  source: z.literal("profile"),
  field: z.string().min(1),
  op: z.enum(PROFILE_EQUALITY_OPS),
  value: z.unknown(),
});

const profileInclusionRule = z.object({
  source: z.literal("profile"),
  field: z.string().min(1),
  op: z.enum(PROFILE_INCLUSION_OPS),
  value: z.array(z.unknown()).min(1),
});

const commitmentRule = z.object({
  source: z.literal("commitment"),
  field: z.string().min(1),
  op: z.enum(COMPARISON_OPS),
  value: z.union([z.number(), z.boolean()]),
});

const addOnPurchaseRule = z.object({
  source: z.literal("add_on"),
  addOnId: z.uuid(),
  op: z.enum(["purchased", "not_purchased"]),
});

const addOnAnyPurchasedRule = z.object({
  source: z.literal("add_on"),
  addOnIds: z.array(z.uuid()).min(1),
  op: z.literal("any_purchased"),
});

export const tierEligibilityRule = z.union([
  profileEqualityRule,
  profileInclusionRule,
  commitmentRule,
  addOnPurchaseRule,
  addOnAnyPurchasedRule,
]);

export type TierEligibilityRule = z.infer<typeof tierEligibilityRule>;
export const tierEligibilityRules = z.array(tierEligibilityRule);
export type TierEligibilityRules = z.infer<typeof tierEligibilityRules>;
