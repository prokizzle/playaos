import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { discountsApplied, feeAssignments } from "@playa-os/db/schema";
import { getDefaultOrgId } from "@playa-os/portal-auth/context";
import { isNull, sql } from "drizzle-orm";

/** Tx-scoped fee assignment write — for callers that need it atomic with other writes in their own transaction. */
export async function applyUserFeeAssignment(
  tx: Tx,
  userId: string,
  feeTierId: string,
  discountCodeId: string | null,
  feeType: "base" | "addon",
  orgId: string,
) {
  const year = new Date().getFullYear();

  await tx
    .insert(feeAssignments)
    .values({
      orgId,
      userId,
      year,
      feeTierId,
      feeType,
      assignedAt: new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: [feeAssignments.orgId, feeAssignments.userId, feeAssignments.year, feeAssignments.feeType],
      targetWhere: isNull(feeAssignments.eventId),
      set: {
        feeTierId,
        assignedAt: new Date().toISOString(),
      },
    });

  if (!discountCodeId) {
    return;
  }

  const inserted = await tx
    .insert(discountsApplied)
    .values({
      orgId,
      userId,
      discountCodeId,
      year,
      appliedAt: new Date().toISOString(),
    })
    .onConflictDoNothing({
      target: [discountsApplied.orgId, discountsApplied.userId, discountsApplied.year, discountsApplied.discountCodeId],
      where: isNull(discountsApplied.eventId),
    })
    .returning({ id: discountsApplied.id });

  if (inserted.length > 0) {
    await tx.execute(sql`UPDATE discount_codes SET current_uses = current_uses + 1 WHERE id = ${discountCodeId}`);
  }
}

export async function updateUserFees(
  userId: string,
  feeTierId: string,
  discountCodeId: string | null,
  feeType: "base" | "addon" = "base",
  options?: { orgId?: string },
) {
  const orgId = options?.orgId ?? (await getDefaultOrgId());

  await dbAdmin.transaction((tx) => applyUserFeeAssignment(tx, userId, feeTierId, discountCodeId, feeType, orgId));
}
