import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import {
  addOns,
  commitments,
  feeTiers,
  memberAddOns,
  memberCampYears,
  memberCommitments,
  profiles,
} from "@playa-os/db/schema";
import {
  duesTierKeyFromFeeTierName,
  feeTierNameFromDuesTierKey,
} from "@playa-os/portal-data/contracts/givebutter-widget-keys";
import type { TierEligibilityRule } from "@playa-os/portal-data/contracts/tier-eligibility-rule";
import {
  type EligibilityContext,
  enrichHumanReason,
  evaluateEligibility,
} from "@playa-os/portal-data/services/eligibility";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, notLike } from "drizzle-orm";
import { z } from "zod";

const selectTierSchema = z.object({
  tier: z.string().min(1),
});

/**
 * POST /api/member/dues
 * Selects a dues tier for the authenticated member.
 * Validates tier eligibility rules against the member's commitments,
 * purchased add-ons, and profile context.
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const body = await request.json();
    const validated = selectTierSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { tier } = validated.data;
    const currentYear = new Date().getFullYear();
    const orgId = user.orgId;
    const userId = user.id;

    // Resolve the tier against the org's active fee_tiers and fetch its
    // eligibility rules in one round-trip.
    const tierRows = await dbAdmin
      .select({
        id: feeTiers.id,
        name: feeTiers.name,
        displayName: feeTiers.displayName,
        amount: feeTiers.amount,
        eligibilityRules: feeTiers.eligibilityRules,
      })
      .from(feeTiers)
      .where(
        and(
          // The base tier is named base_dues; accept its member-facing `base` key too (D2).
          eq(feeTiers.name, feeTierNameFromDuesTierKey(tier)),
          eq(feeTiers.orgId, orgId),
          eq(feeTiers.year, currentYear),
          eq(feeTiers.isActive, true),
          // RV tiers (rv_* slugs) are add-on fees, not member-selectable dues tiers.
          notLike(feeTiers.name, "rv\\_%"),
        ),
      )
      .limit(1);

    const tierRow = tierRows[0];
    if (!tierRow) {
      return apiError("Invalid tier", 400);
    }

    const profile = await dbAdmin.query.profiles.findFirst({
      columns: { id: true, selectedDuesTier: true },
      where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
    });

    if (!profile) {
      return apiError("Profile not found", 404);
    }

    const rules = (tierRow.eligibilityRules as TierEligibilityRule[]) ?? [];

    // Build the eligibility context from the same sources as saveDuesTier.
    const [campYear, commitmentDefs, memberCommitmentRows, purchasedAddOnRows, addOnDefs] = await Promise.all([
      dbAdmin.query.memberCampYears.findFirst({
        columns: { transportMode: true },
        where: and(
          eq(memberCampYears.userId, userId),
          eq(memberCampYears.year, currentYear),
          eq(memberCampYears.orgId, orgId),
        ),
      }),
      dbAdmin
        .select({ id: commitments.id, name: commitments.name, displayName: commitments.displayName })
        .from(commitments)
        .where(and(eq(commitments.orgId, orgId), eq(commitments.year, currentYear), eq(commitments.isActive, true))),
      dbAdmin
        .select({ commitmentId: memberCommitments.commitmentId, value: memberCommitments.value })
        .from(memberCommitments)
        .where(
          and(
            eq(memberCommitments.memberId, userId),
            eq(memberCommitments.orgId, orgId),
            eq(memberCommitments.year, currentYear),
          ),
        ),
      dbAdmin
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
      dbAdmin
        .select({ id: addOns.id, displayName: addOns.displayName })
        .from(addOns)
        .where(and(eq(addOns.orgId, orgId), eq(addOns.year, currentYear), eq(addOns.isActive, true))),
    ]);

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
      return apiError(
        blockingRules
          .map((b) => enrichHumanReason(b.rule, { commitments: commitmentDefs, addOns: addOnDefs }))
          .join("; "),
        400,
      );
    }

    // Update the selected tier
    await dbAdmin
      .update(profiles)
      // profiles.selected_dues_tier stores the member-facing tier key (`base`, not `base_dues`).
      .set({ selectedDuesTier: duesTierKeyFromFeeTierName(tierRow.name) })
      .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));

    return apiSuccess({
      selectedTier: tier,
      tierName: tierRow.displayName ?? tierRow.name,
      amount: Number(tierRow.amount),
    });
  } catch (error) {
    logError(error, { action: "member/dues" });
    return apiError("Failed to select dues tier", 500);
  }
}
