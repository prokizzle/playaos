/**
 * A member's own dues tier choice, in the scope the request resolved (ADR-132).
 *
 * - Event scope: the choice is the member's `event_dues_preferences` row for that event, and the
 *   tier, commitments, add-ons and transport are the event's.
 * - Annual scope: the choice is `profiles.selected_dues_tier`, and everything is read from the
 *   configured camp year's event-less rows. The year comes from the caller's scope, never the clock.
 *
 * Lock order (context/knowledge/patterns/event-row-lock-order.md): the org FOR KEY SHARE, then the
 * member's profile (FOR UPDATE on the annual path, which writes it; FOR KEY SHARE on the event path,
 * which only references it), then the event FOR SHARE, then (event path) the member's active participation
 * FOR SHARE; a member who does not take part is refused. An archive of the event waits for the
 * choice, and a choice that starts during an archive is refused as read-only.
 */

import type { Tx } from "@playa-os/db";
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
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { and, eq, isNull, notLike } from "drizzle-orm";

import { duesTierKeyFromFeeTierName, feeTierNameFromDuesTierKey } from "../contracts/givebutter-widget-keys";
import type { TierEligibilityRule } from "../contracts/tier-eligibility-rule";
import { assertEventWritable } from "../org/event-writable";
import { lockActiveParticipation } from "../participation/active-participation-lock";
import { lockOrgKeyShare } from "../participation/org-lock";
import { type EligibilityContext, enrichHumanReason, evaluateEligibility } from "../services/eligibility";
import { definitionScope, effectiveDefinitionsByName } from "./definition-scope";

export interface MemberDuesScope {
  year: number;
  eventId?: string;
}

export interface SelectedDuesTier {
  feeTierId: string;
  name: string;
  displayName: string | null;
  amount: number;
}

/**
 * Record `tierKey` as the member's dues tier in `scope`. Throws NotFoundError for a missing
 * profile, ValidationError for an unknown or ineligible tier, and EventReadOnlyError (from
 * assertEventWritable) for an archived event. Nothing is written on any refusal.
 */
export function selectMemberDuesTier(
  orgId: string,
  profileId: string,
  scope: MemberDuesScope,
  tierKey: string,
): Promise<SelectedDuesTier> {
  return dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    const [profile] = await tx
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
      .limit(1)
      .for(scope.eventId ? "key share" : "update");
    if (!profile) throw new NotFoundError("Profile", profileId);
    if (scope.eventId) {
      await assertEventWritable(tx, orgId, scope.eventId);
      await lockActiveParticipation(tx, orgId, scope.eventId, profileId, NOT_TAKING_PART);
    }

    const tier = await loadTier(tx, orgId, scope, tierKey);
    await assertEligible(tx, orgId, profileId, scope, tier.eligibilityRules as TierEligibilityRule[] | null);

    if (scope.eventId) {
      await tx
        .insert(eventDuesPreferences)
        .values({ orgId, eventId: scope.eventId, profileId, feeTierId: tier.id })
        .onConflictDoUpdate({
          target: [eventDuesPreferences.orgId, eventDuesPreferences.eventId, eventDuesPreferences.profileId],
          set: { feeTierId: tier.id, updatedAt: new Date().toISOString() },
        });
    } else {
      await tx
        .update(profiles)
        // profiles.selected_dues_tier stores the member-facing tier key (`base`, not `base_dues`).
        .set({ selectedDuesTier: duesTierKeyFromFeeTierName(tier.name) })
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
    }
    return { feeTierId: tier.id, name: tier.name, displayName: tier.displayName, amount: Number(tier.amount) };
  });
}

/** The tier key names no active, member-selectable tier in the scope. */
export const INVALID_TIER = "Invalid tier";

/** Refused before any read or write, not left to the preference row's participation FK (a 500). */
export const NOT_TAKING_PART = "You are not taking part in this event";

async function loadTier(tx: Tx, orgId: string, scope: MemberDuesScope, tierKey: string) {
  const [tier] = await tx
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
        eq(feeTiers.name, feeTierNameFromDuesTierKey(tierKey)),
        eq(feeTiers.orgId, orgId),
        scope.eventId
          ? eq(feeTiers.eventId, scope.eventId)
          : and(eq(feeTiers.year, scope.year), isNull(feeTiers.eventId)),
        eq(feeTiers.isActive, true),
        // RV tiers (rv_* slugs) are add-on fees, not member-selectable dues tiers.
        notLike(feeTiers.name, "rv\\_%"),
      ),
    )
    .limit(1);
  if (!tier) throw new ValidationError(INVALID_TIER);
  return tier;
}

/** The member's own rows in `scope`: the event's, or the year's event-less ones. */
function memberRowScope(table: typeof memberCommitments | typeof memberAddOns, scope: MemberDuesScope) {
  return scope.eventId ? eq(table.eventId, scope.eventId) : and(eq(table.year, scope.year), isNull(table.eventId));
}

async function loadTransportMode(tx: Tx, orgId: string, profileId: string, scope: MemberDuesScope) {
  if (scope.eventId) {
    const [row] = await tx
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
          eq(eventParticipations.eventId, scope.eventId),
          eq(eventParticipations.profileId, profileId),
        ),
      )
      .limit(1);
    return row?.transportMode ?? null;
  }
  const [row] = await tx
    .select({ transportMode: memberCampYears.transportMode })
    .from(memberCampYears)
    .where(
      and(
        eq(memberCampYears.userId, profileId),
        eq(memberCampYears.year, scope.year),
        eq(memberCampYears.orgId, orgId),
      ),
    )
    .limit(1);
  return row?.transportMode ?? null;
}

async function assertEligible(
  tx: Tx,
  orgId: string,
  profileId: string,
  scope: MemberDuesScope,
  rules: TierEligibilityRule[] | null,
) {
  const definitions = { eventId: scope.eventId, year: scope.year };
  const [transportMode, commitmentDefs, memberCommitmentRows, purchasedAddOnRows, addOnDefs] = await Promise.all([
    loadTransportMode(tx, orgId, profileId, scope),
    tx
      .select({
        id: commitments.id,
        name: commitments.name,
        displayName: commitments.displayName,
        eventId: commitments.eventId,
      })
      .from(commitments)
      .where(
        and(eq(commitments.orgId, orgId), definitionScope(commitments, definitions), eq(commitments.isActive, true)),
      ),
    tx
      .select({ commitmentId: memberCommitments.commitmentId, value: memberCommitments.value })
      .from(memberCommitments)
      .where(
        and(
          eq(memberCommitments.memberId, profileId),
          eq(memberCommitments.orgId, orgId),
          memberRowScope(memberCommitments, scope),
        ),
      ),
    tx
      .select({ id: memberAddOns.addOnId })
      .from(memberAddOns)
      .where(
        and(
          eq(memberAddOns.memberId, profileId),
          eq(memberAddOns.orgId, orgId),
          memberRowScope(memberAddOns, scope),
          eq(memberAddOns.status, "purchased"),
        ),
      ),
    tx
      .select({ id: addOns.id, displayName: addOns.displayName })
      .from(addOns)
      .where(and(eq(addOns.orgId, orgId), definitionScope(addOns, definitions), eq(addOns.isActive, true))),
  ]);

  // One effective definition per name (event-owned wins), the rule the pay-dues page uses.
  const effectiveCommitmentDefs = effectiveDefinitionsByName(commitmentDefs);
  const idToName = new Map(effectiveCommitmentDefs.map((def) => [def.id, def.name]));
  const commitmentValuesByName: Record<string, number | boolean> = {};
  for (const row of memberCommitmentRows) {
    const name = idToName.get(row.commitmentId);
    if (name) commitmentValuesByName[name] = row.value as unknown as number | boolean;
  }

  const ctx: EligibilityContext = {
    profile: { id: profileId, transportMode },
    commitments: commitmentValuesByName,
    addOns: new Set(purchasedAddOnRows.map((r) => r.id)),
  };
  const { eligible, blockingRules } = evaluateEligibility(rules ?? [], ctx);
  if (!eligible) {
    throw new ValidationError(
      blockingRules
        .map((b) => enrichHumanReason(b.rule, { commitments: effectiveCommitmentDefs, addOns: addOnDefs }))
        .join("; "),
    );
  }
}
