"use server";

import { db } from "@playa-os/db/client";
import {
  addOns,
  commitments,
  feeTiers,
  memberAddOns,
  memberCampYears,
  memberCommitments,
  profiles,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import type { TierEligibilityRule } from "@playa-os/portal-data/contracts/tier-eligibility-rule";
import {
  type EligibilityContext,
  enrichHumanReason,
  evaluateEligibility,
} from "@playa-os/portal-data/services/eligibility";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, notInArray } from "drizzle-orm";

import type { DuesTier } from "@/lib/content";

// Intentional inline copy of RV_TIER_NAMES (see apps/portal/src/lib/dues-tiers.ts:15).
// Importing the shared constant pulls dues-tiers.ts into this action's
// transitive graph and triggers an unrelated schema/relations.ts evaluation
// that breaks `actions.test.ts`'s minimal `@playa-os/db/schema` sentinel mock.
// Follow-up: PLA-XXX to unify after the test-mock infrastructure is overhauled.
const RV_TIER_NAMES: string[] = ["rv_30amp", "rv_50amp"];

export async function saveDuesTier(tier: DuesTier) {
  const { orgId, userId } = await requireOrgContext();
  const currentYear = new Date().getFullYear();

  // Load tier + eligibility context. Wrap all reads so a transient DB failure
  // surfaces as a recoverable error message instead of throwing back to the
  // client — the success-but-ineligible branch is handled separately below.
  let tierRow: { id: string; name: string; eligibilityRules: unknown } | undefined;
  let commitmentDefs: Array<{ id: string; name: string; displayName: string }> = [];
  let memberCommitmentRows: Array<{ commitmentId: string; value: unknown }> = [];
  let purchasedAddOnRows: Array<{ id: string }> = [];
  let addOnDefs: Array<{ id: string; displayName: string }> = [];
  let campYear: { transportMode: string | null } | undefined;
  try {
    // The selected tier comes in as a string; resolve it against the org's
    // active fee_tiers so we both validate the slug AND fetch eligibility rules
    // for the engine in one round-trip.
    const tierRows = await db
      .select({
        id: feeTiers.id,
        name: feeTiers.name,
        eligibilityRules: feeTiers.eligibilityRules,
      })
      .from(feeTiers)
      .where(
        and(
          eq(feeTiers.name, tier),
          eq(feeTiers.orgId, orgId),
          eq(feeTiers.year, currentYear),
          eq(feeTiers.isActive, true),
          // RV tier names are add-on fees, not member-selectable dues tiers.
          notInArray(feeTiers.name, RV_TIER_NAMES),
        ),
      )
      .limit(1);

    tierRow = tierRows[0];
    if (!tierRow) {
      return { error: "Selected tier is not available for your camp." };
    }

    // Build the eligibility context from the same sources the page uses.
    [campYear, commitmentDefs, memberCommitmentRows, purchasedAddOnRows, addOnDefs] = await Promise.all([
      db.query.memberCampYears.findFirst({
        columns: { transportMode: true },
        where: and(
          eq(memberCampYears.userId, userId),
          eq(memberCampYears.year, currentYear),
          eq(memberCampYears.orgId, orgId),
        ),
      }),
      db
        .select({ id: commitments.id, name: commitments.name, displayName: commitments.displayName })
        .from(commitments)
        .where(and(eq(commitments.orgId, orgId), eq(commitments.year, currentYear), eq(commitments.isActive, true))),
      db
        .select({ commitmentId: memberCommitments.commitmentId, value: memberCommitments.value })
        .from(memberCommitments)
        .where(
          and(
            eq(memberCommitments.memberId, userId),
            eq(memberCommitments.orgId, orgId),
            eq(memberCommitments.year, currentYear),
          ),
        ),
      db
        .select({ id: memberAddOns.addOnId })
        .from(memberAddOns)
        .where(
          and(
            eq(memberAddOns.memberId, userId),
            eq(memberAddOns.orgId, orgId),
            eq(memberAddOns.year, currentYear),
            eq(memberAddOns.status, "purchased"),
          ),
        ),
      db
        .select({ id: addOns.id, displayName: addOns.displayName })
        .from(addOns)
        .where(and(eq(addOns.orgId, orgId), eq(addOns.year, currentYear), eq(addOns.isActive, true))),
    ]);
  } catch (error) {
    logError(error, { action: "saveDuesTier:load" });
    return { error: "Could not load tier data, please try again." };
  }

  const rules = (tierRow.eligibilityRules as TierEligibilityRule[]) ?? [];

  // Map commitment values from id-keyed to name-keyed for the evaluator.
  const idToName = new Map<string, string>();
  for (const def of commitmentDefs) {
    idToName.set(def.id, def.name);
  }
  const commitmentValuesByName: Record<string, number | boolean> = {};
  for (const row of memberCommitmentRows) {
    const name = idToName.get(row.commitmentId);
    if (name) {
      commitmentValuesByName[name] = row.value as unknown as number | boolean;
    }
  }

  const ctx: EligibilityContext = {
    profile: { id: userId, transportMode: campYear?.transportMode ?? null },
    commitments: commitmentValuesByName,
    addOns: new Set(purchasedAddOnRows.map((r) => r.id)),
  };

  const { eligible, blockingRules } = evaluateEligibility(rules, ctx);
  if (!eligible) {
    return {
      error: blockingRules
        .map((b) => enrichHumanReason(b.rule, { commitments: commitmentDefs, addOns: addOnDefs }))
        .join("; "),
    };
  }

  try {
    await db
      .update(profiles)
      .set({ selectedDuesTier: tier } as Record<string, unknown>)
      .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));
  } catch (error) {
    logError(error, { action: "saveDuesTier" });
    return { error: "Failed to save tier selection" };
  }

  invalidate.memberPayDues();
  track(userId, EVENTS.DUES_TIER_SELECTED, { tier });
  return { success: true };
}
