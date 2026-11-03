"use server";

import { dbAdmin } from "@playa-os/db/client";
import {
  addOns,
  campParticipationDetails,
  commitments,
  eventDuesPreferences,
  eventParticipations,
  feeTiers,
  memberAddOns,
  memberCampYears,
  memberCommitments,
  profiles,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import {
  duesTierKeyFromFeeTierName,
  feeTierNameFromDuesTierKey,
} from "@playa-os/portal-data/contracts/givebutter-widget-keys";
import type { TierEligibilityRule } from "@playa-os/portal-data/contracts/tier-eligibility-rule";
import { definitionScope, effectiveDefinitionsByName } from "@playa-os/portal-data/dues/definition-scope";
import { authorizeSubmittedDuesScope } from "@playa-os/portal-data/dues/submitted-scope";
import {
  type EligibilityContext,
  enrichHumanReason,
  evaluateEligibility,
} from "@playa-os/portal-data/services/eligibility";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, isNull, notLike } from "drizzle-orm";

import type { DuesTier } from "@/lib/content";

/**
 * `scope` is the dues scope the page rendered (an event id or `"annual"`), bound by the page.
 * It is re-authorized here; the event preference cookie is never read at submit time (ADR-129).
 */
export async function saveDuesTier(scope: string, tier: DuesTier) {
  const { orgId, userId, profileId, role } = await requireOrgContext();
  let selectedEvent: { id: string } | undefined;
  try {
    const authorized = await authorizeSubmittedDuesScope({ orgId, profileId, role }, scope);
    selectedEvent = authorized.kind === "event" ? authorized.event : undefined;
  } catch (error) {
    // A stale or tampered scope is an expected user-driven rejection, not an operational error.
    if (!(error instanceof ForbiddenError)) logError(error, { action: "saveDuesTier:scope" });
    return { error: "This event is no longer available for dues selection." };
  }
  const currentYear = new Date().getFullYear();

  // Load tier + eligibility context. Wrap all reads so a transient DB failure
  // surfaces as a recoverable error message instead of throwing back to the
  // client — the success-but-ineligible branch is handled separately below.
  let tierRow: { id: string; name: string; eligibilityRules: unknown } | undefined;
  let commitmentDefs: Array<{ id: string; name: string; displayName: string; eventId: string | null }> = [];
  let memberCommitmentRows: Array<{ commitmentId: string; value: unknown }> = [];
  let purchasedAddOnRows: Array<{ id: string }> = [];
  let addOnDefs: Array<{ id: string; displayName: string }> = [];
  let campYear: { transportMode: string | null } | undefined;
  try {
    // The selected tier comes in as a string; resolve it against the org's
    // active fee_tiers so we both validate the slug AND fetch eligibility rules
    // for the engine in one round-trip.
    const tierRows = await dbAdmin
      .select({
        id: feeTiers.id,
        name: feeTiers.name,
        eligibilityRules: feeTiers.eligibilityRules,
      })
      .from(feeTiers)
      .where(
        and(
          // The base tier is named base_dues; accept its member-facing `base` key too (D2).
          eq(feeTiers.name, feeTierNameFromDuesTierKey(tier)),
          eq(feeTiers.orgId, orgId),
          selectedEvent
            ? eq(feeTiers.eventId, selectedEvent.id)
            : and(eq(feeTiers.year, currentYear), isNull(feeTiers.eventId)),
          eq(feeTiers.isActive, true),
          // RV tiers (rv_* slugs) are add-on fees, not member-selectable dues tiers.
          notLike(feeTiers.name, "rv\\_%"),
        ),
      )
      .limit(1);

    tierRow = tierRows[0];
    if (!tierRow) {
      return { error: "Selected tier is not available for your camp." };
    }

    // Build the eligibility context from the same sources the page uses.
    [campYear, commitmentDefs, memberCommitmentRows, purchasedAddOnRows, addOnDefs] = await Promise.all([
      selectedEvent
        ? dbAdmin
            .select({ transportMode: campParticipationDetails.transportMode })
            .from(eventParticipations)
            .innerJoin(
              campParticipationDetails,
              and(
                eq(campParticipationDetails.orgId, eventParticipations.orgId),
                eq(campParticipationDetails.eventId, eventParticipations.eventId),
                eq(campParticipationDetails.participationId, eventParticipations.id),
              ),
            )
            .where(
              and(
                eq(eventParticipations.orgId, orgId),
                eq(eventParticipations.eventId, selectedEvent.id),
                eq(eventParticipations.profileId, userId),
              ),
            )
            .then((rows) => rows[0])
        : dbAdmin.query.memberCampYears.findFirst({
            columns: { transportMode: true },
            where: and(
              eq(memberCampYears.userId, userId),
              eq(memberCampYears.year, currentYear),
              eq(memberCampYears.orgId, orgId),
            ),
          }),
      dbAdmin
        .select({
          id: commitments.id,
          name: commitments.name,
          displayName: commitments.displayName,
          eventId: commitments.eventId,
        })
        .from(commitments)
        .where(
          and(
            eq(commitments.orgId, orgId),
            definitionScope(commitments, { eventId: selectedEvent?.id, year: currentYear }),
            eq(commitments.isActive, true),
          ),
        ),
      dbAdmin
        .select({ commitmentId: memberCommitments.commitmentId, value: memberCommitments.value })
        .from(memberCommitments)
        .where(
          and(
            eq(memberCommitments.memberId, userId),
            eq(memberCommitments.orgId, orgId),
            selectedEvent
              ? eq(memberCommitments.eventId, selectedEvent.id)
              : and(eq(memberCommitments.year, currentYear), isNull(memberCommitments.eventId)),
          ),
        ),
      dbAdmin
        .select({ id: memberAddOns.addOnId })
        .from(memberAddOns)
        .where(
          and(
            eq(memberAddOns.memberId, userId),
            eq(memberAddOns.orgId, orgId),
            selectedEvent
              ? eq(memberAddOns.eventId, selectedEvent.id)
              : and(eq(memberAddOns.year, currentYear), isNull(memberAddOns.eventId)),
            eq(memberAddOns.status, "purchased"),
          ),
        ),
      dbAdmin
        .select({ id: addOns.id, displayName: addOns.displayName })
        .from(addOns)
        .where(
          and(
            eq(addOns.orgId, orgId),
            definitionScope(addOns, { eventId: selectedEvent?.id, year: currentYear }),
            eq(addOns.isActive, true),
          ),
        ),
    ]);
  } catch (error) {
    logError(error, { action: "saveDuesTier:load" });
    return { error: "Could not load tier data, please try again." };
  }

  const rules = (tierRow.eligibilityRules as TierEligibilityRule[]) ?? [];

  // One effective definition per name (event-owned wins), the same rule the page uses.
  const effectiveCommitmentDefs = effectiveDefinitionsByName(commitmentDefs);
  // Map commitment values from id-keyed to name-keyed for the evaluator.
  const idToName = new Map<string, string>();
  for (const def of effectiveCommitmentDefs) {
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
        .map((b) => enrichHumanReason(b.rule, { commitments: effectiveCommitmentDefs, addOns: addOnDefs }))
        .join("; "),
    };
  }

  try {
    if (selectedEvent) {
      await dbAdmin
        .insert(eventDuesPreferences)
        .values({ orgId, eventId: selectedEvent.id, profileId: userId, feeTierId: tierRow.id })
        .onConflictDoUpdate({
          target: [eventDuesPreferences.orgId, eventDuesPreferences.eventId, eventDuesPreferences.profileId],
          set: { feeTierId: tierRow.id, updatedAt: new Date().toISOString() },
        });
    } else {
      await dbAdmin
        .update(profiles)
        // Annual profiles.selected_dues_tier retains the member-facing key (`base`).
        .set({ selectedDuesTier: duesTierKeyFromFeeTierName(tierRow.name) } as Record<string, unknown>)
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));
    }
  } catch (error) {
    logError(error, { action: "saveDuesTier" });
    return { error: "Failed to save tier selection" };
  }

  invalidate.memberPayDues();
  track(userId, EVENTS.DUES_TIER_SELECTED, { tier });
  return { success: true };
}
