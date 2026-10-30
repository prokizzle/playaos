"use server";

import { dbAdmin } from "@playa-os/db/client";
import { commitments, memberCommitments } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray, isNull } from "drizzle-orm";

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
 * Persists a member's commitment values for the current year, upserting one
 * row per commitment. Every value is validated against the live commitment
 * definition (org-scoped + active) before any write happens — an unknown id
 * or bounds violation aborts the whole batch and writes nothing.
 */
export async function saveMemberCommitments(
  values: Record<string, CommitmentValue>,
): Promise<{ success: boolean; error?: string }> {
  try {
    const { orgId, userId } = await requireOrgContext();
    // TODO PLA-681 replace with getActiveCampYear(orgId)
    const year = new Date().getFullYear();

    const entries = Object.entries(values);
    if (entries.length === 0) {
      return { success: true };
    }

    const ids = entries.map(([id]) => id);

    // Batch the def lookup — one query for all submitted ids, scoped to the
    // org + current year + active. Anything missing from the result trips the
    // "unknown commitment" path below; we never write outside the active set.
    const defRows = await dbAdmin
      .select({
        id: commitments.id,
        dataType: commitments.dataType,
        minValue: commitments.minValue,
        maxValue: commitments.maxValue,
      })
      .from(commitments)
      .where(
        and(
          inArray(commitments.id, ids),
          eq(commitments.orgId, orgId),
          eq(commitments.year, year),
          eq(commitments.isActive, true),
        ),
      );

    const defsById = new Map<string, (typeof defRows)[number]>();
    for (const row of defRows) {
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
            value,
            year,
          })
          .onConflictDoUpdate({
            target: [
              memberCommitments.orgId,
              memberCommitments.memberId,
              memberCommitments.commitmentId,
              memberCommitments.year,
            ],
            targetWhere: isNull(memberCommitments.eventId),
            set: { value, updatedAt: new Date().toISOString() },
          });
      }
    });

    invalidate.memberPayDues();
    invalidate.memberCommitments();
    return { success: true };
  } catch (error) {
    logError(error, { action: "saveMemberCommitments" });
    return { success: false, error: "Failed to save commitments" };
  }
}

/**
 * Loads a member's persisted commitment values for the given year as a
 * `{ commitmentId: value }` map. Values are returned as the raw `jsonb` —
 * consumers know the expected type from the matching CommitmentDef.
 */
export async function getMemberCommitmentValues(
  orgId: string,
  userId: string,
  year: number,
): Promise<Record<string, CommitmentValue>> {
  const rows = await dbAdmin
    .select({
      commitmentId: memberCommitments.commitmentId,
      value: memberCommitments.value,
    })
    .from(memberCommitments)
    .where(
      and(eq(memberCommitments.memberId, userId), eq(memberCommitments.orgId, orgId), eq(memberCommitments.year, year)),
    );

  const out: Record<string, CommitmentValue> = {};
  for (const row of rows) {
    // `value` is jsonb — at runtime it's `number | boolean` per the
    // commitment dataType. Cast through unknown to keep TS honest without
    // re-validating here (write path enforces the invariant).
    out[row.commitmentId] = row.value as unknown as CommitmentValue;
  }
  return out;
}
