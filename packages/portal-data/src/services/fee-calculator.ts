import { db } from "@playa-os/db/client";
import { discountCodes, discountsApplied, feeAssignments, feeTiers, pricingWindows } from "@playa-os/db/schema";
import { getDefaultOrgId } from "@playa-os/portal-auth/context";
import { isRvType, type ShelterType } from "@playa-os/portal-data/contracts/shelters";
import { and, eq, gte, lte, sql } from "drizzle-orm";

export async function calculateMemberFees(
  _memberId: string,
  shelterType: string | null,
  rvAmperage: number | null,
  discountCode: string | null,
  paymentDate: Date = new Date(),
  options?: { orgId?: string },
): Promise<{
  feeTierId: string;
  tierName: string;
  baseAmount: number;
  discountAmount: number;
  finalAmount: number;
  pricingWindow: string;
  discountCodeId: string | null;
}> {
  const orgId = options?.orgId ?? (await getDefaultOrgId());
  const year = paymentDate.getFullYear();

  // 1. Determine fee tier based on shelter type
  let tierName = "base";
  if (shelterType && isRvType(shelterType as ShelterType) && rvAmperage) {
    tierName = rvAmperage >= 50 ? "rv_50amp" : "rv_30amp";
  }

  // 2. Get fee tier
  const tier = await db.query.feeTiers.findFirst({
    where: and(
      eq(feeTiers.name, tierName),
      eq(feeTiers.year, year),
      eq(feeTiers.isActive, true),
      eq(feeTiers.orgId, orgId),
    ),
  });

  if (!tier) {
    throw new Error(`Fee tier not found: ${tierName} for year ${year}`);
  }

  // 3. Get current pricing window
  const window = await db.query.pricingWindows.findFirst({
    where: and(
      eq(pricingWindows.feeTierId, tier.id),
      lte(pricingWindows.startsAt, paymentDate.toISOString()),
      gte(pricingWindows.endsAt, paymentDate.toISOString()),
      eq(pricingWindows.orgId, orgId),
    ),
  });

  let baseAmount = Number(tier.amount);
  let pricingWindowName = "Default";

  if (window) {
    baseAmount = Number(window.baseAmount);
    pricingWindowName = window.name;
  }

  // 4. Apply discount code if provided
  let discountAmount = 0;
  let discountCodeId: string | null = null;

  if (discountCode) {
    const discount = await db.query.discountCodes.findFirst({
      where: and(
        eq(discountCodes.code, discountCode.toUpperCase()),
        eq(discountCodes.year, year),
        eq(discountCodes.isActive, true),
        eq(discountCodes.orgId, orgId),
      ),
    });

    if (discount) {
      // Check if discount applies to this tier
      const applies = discount.appliesTo === null || discount.appliesTo.includes(tierName);

      // Check usage limits
      const underLimit = discount.maxUses === null || (discount.currentUses ?? 0) < discount.maxUses;

      // Check date validity
      const now = new Date();
      const validFrom = discount.validFrom ? new Date(discount.validFrom) : null;
      const validUntil = discount.validUntil ? new Date(discount.validUntil) : null;
      const inDateRange = (!validFrom || now >= validFrom) && (!validUntil || now <= validUntil);

      if (applies && underLimit && inDateRange) {
        discountCodeId = discount.id;

        switch (discount.discountType) {
          case "fixed":
            discountAmount = Number(discount.discountValue);
            break;
          case "percent":
            discountAmount = baseAmount * (Number(discount.discountValue) / 100);
            break;
          case "set_price":
            discountAmount = baseAmount - Number(discount.discountValue);
            break;
        }
      }
    }
  }

  const finalAmount = Math.max(0, baseAmount - discountAmount);

  return {
    feeTierId: tier.id,
    tierName: tier.displayName,
    baseAmount,
    discountAmount,
    finalAmount,
    pricingWindow: pricingWindowName,
    discountCodeId,
  };
}

export async function updateUserFees(
  userId: string,
  feeTierId: string,
  _amountOwed: number, // Amount is now calculated from fee_assignments + discounts_applied
  discountCodeId: string | null,
  feeType: "base" | "addon" = "base",
  options?: { orgId?: string },
) {
  const year = new Date().getFullYear();
  const orgId = options?.orgId ?? (await getDefaultOrgId());

  await db.transaction(async (tx) => {
    // Upsert fee assignment — UNIQUE(user_id, fee_type, year) handles dedup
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
        target: [feeAssignments.userId, feeAssignments.feeType, feeAssignments.year],
        set: {
          feeTierId,
          assignedAt: new Date().toISOString(),
        },
      });

    // Apply discount code if provided
    if (discountCodeId) {
      // ON CONFLICT DO NOTHING — idempotent, eliminates race condition
      // If the row already exists, returning() returns empty array → skip increment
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
          target: [discountsApplied.userId, discountsApplied.year, discountsApplied.discountCodeId],
        })
        .returning({ id: discountsApplied.id });

      if (inserted.length > 0) {
        await tx.execute(sql`UPDATE discount_codes SET current_uses = current_uses + 1 WHERE id = ${discountCodeId}`);
      }
    }
  });
}

// Alias for backward compatibility
export const updateMemberFees = updateUserFees;
