/**
 * A member's own commitment values, in the scope the request resolved (ADR-132).
 *
 * - Event scope: one `member_commitments` row per commitment for that event (`year` null), against
 *   the event's own definitions or reusable ones (event_id and year both null).
 * - Annual scope: one row per commitment for the configured camp year, against that year's
 *   event-less definitions. The year comes from the caller's scope, never the clock.
 *
 * Lock order on the event path (context/knowledge/patterns/event-row-lock-order.md): the org FOR KEY
 * SHARE, the member's profile FOR KEY SHARE (the rows only reference it), the event FOR SHARE, then
 * the member's active participation FOR SHARE. An archive of the event waits for the save, and a
 * save that starts during an archive is refused as read-only. A participation that is not confirmed,
 * or that answered `not_attending`, is refused before any write; the participant foreign key alone
 * only proves the row exists. The definition-scope trigger
 * (`member_commitments_enforce_definition_scope`) stays as the backstop for the definition check.
 */

import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { commitments, memberCommitments, profiles } from "@playa-os/db/schema";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { and, eq, isNotNull, isNull } from "drizzle-orm";

import { definitionScope, effectiveDefinitionsByName } from "../dues/definition-scope";
import type { MemberDuesScope } from "../dues/select-member-tier";
import { assertEventWritable } from "../org/event-writable";
import { lockActiveParticipation } from "../participation/active-participation-lock";
import { lockOrgKeyShare } from "../participation/org-lock";

export type CommitmentValue = number | boolean;

/** Refused before any write, not left to the participant foreign key (a 23503). */
export const NOT_TAKING_PART = "You are not taking part in this event";

interface CommitmentDefRow {
  id: string;
  dataType: string;
  minValue: number | null;
  maxValue: number | null;
}

function validateValue(def: CommitmentDefRow, value: CommitmentValue): string | null {
  if (def.dataType === "integer") {
    if (typeof value !== "number" || !Number.isInteger(value)) {
      return `Value for commitment ${def.id} must be an integer.`;
    }
    if (def.minValue !== null && value < def.minValue) {
      return `Value for commitment ${def.id} must be >= ${def.minValue}.`;
    }
    if (def.maxValue !== null && value > def.maxValue) {
      return `Value for commitment ${def.id} must be <= ${def.maxValue}.`;
    }
    return null;
  }
  if (def.dataType === "boolean") {
    return typeof value === "boolean" ? null : `Value for commitment ${def.id} must be a boolean.`;
  }
  return `Unsupported data type for commitment: ${def.id}`;
}

/**
 * Load every active definition in scope and keep one per name (event-owned wins, as on the page).
 * A submitted id missing from that set, including a reusable definition shadowed by an event-owned
 * one, is unknown: nothing is written outside the effective set.
 */
async function loadEffectiveDefinitions(tx: Tx, orgId: string, scope: MemberDuesScope) {
  const rows = await tx
    .select({
      id: commitments.id,
      name: commitments.name,
      eventId: commitments.eventId,
      dataType: commitments.dataType,
      minValue: commitments.minValue,
      maxValue: commitments.maxValue,
    })
    .from(commitments)
    .where(
      and(
        eq(commitments.orgId, orgId),
        definitionScope(commitments, { eventId: scope.eventId, year: scope.year }),
        eq(commitments.isActive, true),
      ),
    );
  return new Map(effectiveDefinitionsByName(rows).map((row) => [row.id, row]));
}

/** The event path's locks, in lattice order. The annual path takes none. */
async function lockEventScope(tx: Tx, orgId: string, profileId: string, eventId: string): Promise<void> {
  await lockOrgKeyShare(tx, orgId);
  const [profile] = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
    .limit(1)
    .for("key share");
  if (!profile) throw new NotFoundError("Profile", profileId);
  await assertEventWritable(tx, orgId, eventId);
  await lockActiveParticipation(tx, orgId, eventId, profileId, NOT_TAKING_PART);
}

/**
 * Upsert `values` (`{ commitmentId: value }`) as the member's commitments in `scope`, all or
 * nothing. Throws ValidationError for a non-participant (NOT_TAKING_PART), an unknown commitment or
 * an invalid value; EventReadOnlyError for an archived event; NotFoundError for a missing event or
 * profile. Nothing is written on any refusal. An empty `values` writes nothing and takes no lock.
 */
export async function saveMemberCommitmentValues(
  orgId: string,
  profileId: string,
  scope: MemberDuesScope,
  values: Record<string, CommitmentValue>,
): Promise<void> {
  const entries = Object.entries(values);
  if (entries.length === 0) return;
  const { eventId } = scope;

  await dbAdmin.transaction(async (tx) => {
    if (eventId) await lockEventScope(tx, orgId, profileId, eventId);

    const defsById = await loadEffectiveDefinitions(tx, orgId, scope);
    for (const [commitmentId, value] of entries) {
      const def = defsById.get(commitmentId);
      if (!def) throw new ValidationError(`Unknown commitment: ${commitmentId}`);
      const invalid = validateValue(def, value);
      if (invalid) throw new ValidationError(invalid);
    }

    for (const [commitmentId, value] of entries) {
      await tx
        .insert(memberCommitments)
        .values({ orgId, memberId: profileId, commitmentId, eventId, value, year: eventId ? null : scope.year })
        .onConflictDoUpdate({
          target: eventId
            ? [
                memberCommitments.orgId,
                memberCommitments.eventId,
                memberCommitments.memberId,
                memberCommitments.commitmentId,
              ]
            : [
                memberCommitments.orgId,
                memberCommitments.memberId,
                memberCommitments.commitmentId,
                memberCommitments.year,
              ],
          // Both unique keys are partial indexes; ON CONFLICT must repeat the matching predicate.
          targetWhere: eventId ? isNotNull(memberCommitments.eventId) : isNull(memberCommitments.eventId),
          set: { value, updatedAt: new Date().toISOString() },
        });
    }
  });
}
