"use server";

import { dbAdmin } from "@playa-os/db/client";
import { commitments, memberCommitments } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { definitionScope, effectiveDefinitionsByName } from "@playa-os/portal-data/dues/definition-scope";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, isNotNull, isNull } from "drizzle-orm";

import { resolveSubmittedDuesScope } from "@/lib/submitted-dues-scope";

import { SAVE_COMMITMENTS_FAILED, STALE_COMMITMENTS_SCOPE } from "./save-commitments-messages";

type CommitmentValue = number | boolean;
type CommitmentDataType = "integer" | "boolean";

interface CommitmentDefRow {
  id: string;
  dataType: CommitmentDataType;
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
  if (typeof value !== "boolean") {
    return `Value for commitment ${def.id} must be a boolean.`;
  }
  return null;
}

/**
 * Persists a member's commitment values for the scope the page rendered
 * (`scope`: the page's `eventScopeToken`, an event id or `annual:<year>`, re-authorized here and
 * never re-read from the request's event selection, ADR-129), upserting one row per commitment.
 * The year is the one the form rendered (ADR-132): the annual year while it is still the configured
 * camp year, or the event's comparison year; never the server clock. A stale scope writes nothing. Every value is validated against the live commitment
 * definition (org-scoped + active) before any write happens — an unknown id
 * or bounds violation aborts the whole batch and writes nothing.
 */
export async function saveMemberCommitments(
  scope: string,
  values: Record<string, CommitmentValue>,
): Promise<{ success: boolean; error?: string }> {
  try {
    const { orgId, userId, profileId, role } = await requireOrgContext();
    const submitted = await resolveSubmittedDuesScope({ orgId, profileId, role }, scope);
    if (!submitted) return { success: false, error: STALE_COMMITMENTS_SCOPE };
    const { year, eventId } = submitted;

    const entries = Object.entries(values);
    if (entries.length === 0) {
      return { success: true };
    }

    // Load every active definition in scope and keep one per name (event-owned
    // wins, as on the page). A submitted id missing from that set — including a
    // reusable definition shadowed by an event-owned one — trips the "unknown
    // commitment" path below; we never write outside the effective set.
    const scopedDefRows = await dbAdmin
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
          definitionScope(commitments, { eventId, year }),
          eq(commitments.isActive, true),
        ),
      );

    const defsById = new Map<string, (typeof scopedDefRows)[number]>();
    for (const row of effectiveDefinitionsByName(scopedDefRows)) {
      defsById.set(row.id, row);
    }

    // Pre-validate every value against the live definition before opening a
    // transaction. Keeps the failure path cheap and avoids partial writes.
    const validated: Array<{ commitmentId: string; value: CommitmentValue }> = [];
    for (const [commitmentId, value] of entries) {
      const def = defsById.get(commitmentId);
      if (!def) {
        return { success: false, error: `Unknown commitment: ${commitmentId}` };
      }

      if (def.dataType !== "integer" && def.dataType !== "boolean") {
        return { success: false, error: `Unsupported data type for commitment: ${commitmentId}` };
      }

      const validationError = validateValue(
        { id: def.id, dataType: def.dataType, minValue: def.minValue, maxValue: def.maxValue },
        value,
      );
      if (validationError) {
        return { success: false, error: validationError };
      }

      validated.push({ commitmentId, value });
    }

    await dbAdmin.transaction(async (tx) => {
      for (const { commitmentId, value } of validated) {
        await tx
          .insert(memberCommitments)
          .values({
            orgId,
            memberId: userId,
            commitmentId,
            eventId,
            value,
            year: eventId ? null : year,
          })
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

    invalidate.memberPayDues();
    invalidate.memberCommitments();
    return { success: true };
  } catch (error) {
    logError(error, { action: "saveMemberCommitments" });
    return { success: false, error: SAVE_COMMITMENTS_FAILED };
  }
}
