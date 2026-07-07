/**
 * Scholarship <-> Discount Code sync helpers.
 *
 * Used by scholarship admin actions and the GiveButter webhook to keep a
 * scholarship's linked discount_code in sync (active/inactive, usage count,
 * discounts_applied row).
 *
 * Uses Drizzle for direct DB queries. Bypasses RLS — callers must verify auth
 * AND pass orgId so every UPDATE/INSERT is scoped to the caller's tenant.
 */

import { dbAdmin } from "@playa-os/db/client";
import { discountCodes, discountsApplied } from "@playa-os/db/schema";
import { and, eq, sql } from "drizzle-orm";

/**
 * Mark a discount code as used: deactivate it, bump usage count, and record
 * in discounts_applied.
 */
export async function syncDiscountCodeUsage(discountCodeId: string, userId: string, year: number, orgId: string) {
  // 0. Verify the discount code belongs to the caller's org BEFORE the
  // discounts_applied UPSERT. FK on discountsApplied.discountCodeId only
  // references discount_codes.id (not a composite (id, orgId) key), so
  // without this check a crafted call could otherwise create a
  // cross-tenant discounts_applied row when RLS is bypassed by the
  // admin client.
  const [code] = await dbAdmin
    .select({ id: discountCodes.id })
    .from(discountCodes)
    .where(and(eq(discountCodes.id, discountCodeId), eq(discountCodes.orgId, orgId)))
    .limit(1);
  if (!code) {
    throw new Error(`discount_code ${discountCodeId} does not belong to org ${orgId}`);
  }

  // 1. Deactivate the code (scoped to this org).
  await deactivateDiscountCode(discountCodeId, orgId);

  // 2. Increment usage count — scoped to (id, orgId) so a stray id collision
  // can't bump another tenant's discount code counter.
  await dbAdmin
    .update(discountCodes)
    .set({ currentUses: sql`COALESCE(${discountCodes.currentUses}, 0) + 1` })
    .where(and(eq(discountCodes.id, discountCodeId), eq(discountCodes.orgId, orgId)));

  // 3. Upsert discounts_applied row.
  await dbAdmin
    .insert(discountsApplied)
    .values({
      userId,
      year,
      discountCodeId,
      appliedAt: new Date().toISOString(),
      orgId,
    })
    .onConflictDoUpdate({
      target: [discountsApplied.userId, discountsApplied.year, discountsApplied.discountCodeId],
      set: {
        appliedAt: new Date().toISOString(),
      },
    });
}

/**
 * Deactivate a discount code (set is_active = false). orgId required so the
 * UPDATE can't affect another tenant's code if IDs collide.
 */
export async function deactivateDiscountCode(discountCodeId: string, orgId: string) {
  await dbAdmin
    .update(discountCodes)
    .set({ isActive: false })
    .where(and(eq(discountCodes.id, discountCodeId), eq(discountCodes.orgId, orgId)));
}

/**
 * Reactivate a discount code (set is_active = true). orgId required for the
 * same cross-tenant safety as deactivate.
 */
export async function reactivateDiscountCode(discountCodeId: string, orgId: string) {
  await dbAdmin
    .update(discountCodes)
    .set({ isActive: true })
    .where(and(eq(discountCodes.id, discountCodeId), eq(discountCodes.orgId, orgId)));
}
