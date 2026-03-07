/**
 * Scholarship <-> Discount Code sync helpers.
 *
 * Used by scholarship admin actions and the GiveButter webhook to keep a
 * scholarship's linked discount_code in sync (active/inactive, usage count,
 * discounts_applied row).
 *
 * Uses Drizzle for direct DB queries. Bypasses RLS -- callers must verify auth.
 */

import { eq, sql } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { discountCodes, discountsApplied } from "@/lib/drizzle/schema/schema";

/**
 * Mark a discount code as used: deactivate it, bump usage count, and record
 * in discounts_applied.
 */
export async function syncDiscountCodeUsage(discountCodeId: string, userId: string, year: number, orgId: string) {
  // 1. Deactivate the code
  await deactivateDiscountCode(discountCodeId);

  // 2. Increment usage count
  await db
    .update(discountCodes)
    .set({ currentUses: sql`COALESCE(${discountCodes.currentUses}, 0) + 1` })
    .where(eq(discountCodes.id, discountCodeId));

  // 3. Upsert discounts_applied row
  await db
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
 * Deactivate a discount code (set is_active = false).
 */
export async function deactivateDiscountCode(discountCodeId: string) {
  await db.update(discountCodes).set({ isActive: false }).where(eq(discountCodes.id, discountCodeId));
}

/**
 * Reactivate a discount code (set is_active = true).
 * Used when a scholarship status is reverted back to "assigned".
 */
export async function reactivateDiscountCode(discountCodeId: string) {
  await db.update(discountCodes).set({ isActive: true }).where(eq(discountCodes.id, discountCodeId));
}
