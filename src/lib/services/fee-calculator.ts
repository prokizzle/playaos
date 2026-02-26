import { sql } from "drizzle-orm";

import { isRvType, type ShelterType } from "@/lib/contracts/shelters";
import { db } from "@/lib/drizzle";
import { discountsApplied, feeAssignments } from "@/lib/drizzle/schema/schema";
import { createClient } from "@/lib/supabase/server";

// Types for reference - derived from database schema
type _FeeTier = {
  id: string;
  name: string;
  display_name: string;
  amount: number;
};

type _PricingWindow = {
  id: string;
  fee_tier_id: string;
  name: string;
  starts_at: string;
  ends_at: string;
  base_amount: number;
  min_amount: number | null;
  max_amount: number | null;
};

type _DiscountCode = {
  id: string;
  code: string;
  discount_type: "fixed" | "percent" | "set_price";
  discount_value: number;
  applies_to: string[] | null;
  max_uses: number | null;
  current_uses: number;
  valid_from: string | null;
  valid_until: string | null;
};

export async function calculateMemberFees(
  _memberId: string,
  shelterType: string | null,
  rvAmperage: number | null,
  discountCode: string | null,
  paymentDate: Date = new Date(),
): Promise<{
  feeTierId: string;
  tierName: string;
  baseAmount: number;
  discountAmount: number;
  finalAmount: number;
  pricingWindow: string;
  discountCodeId: string | null;
}> {
  const supabase = await createClient();
  const year = paymentDate.getFullYear();

  // 1. Determine fee tier based on shelter type
  let tierName = "base";
  if (shelterType && isRvType(shelterType as ShelterType) && rvAmperage) {
    tierName = rvAmperage >= 50 ? "rv_50amp" : "rv_30amp";
  }

  // 2. Get fee tier
  const { data: tier, error: tierError } = await supabase
    .from("fee_tiers")
    .select("*")
    .eq("name", tierName)
    .eq("year", year)
    .eq("is_active", true)
    .single();

  if (tierError || !tier) {
    throw new Error(`Fee tier not found: ${tierName} for year ${year}`);
  }

  // 3. Get current pricing window
  const { data: window } = await supabase
    .from("pricing_windows")
    .select("*")
    .eq("fee_tier_id", tier.id)
    .lte("starts_at", paymentDate.toISOString())
    .gte("ends_at", paymentDate.toISOString())
    .single();

  let baseAmount = tier.amount;
  let pricingWindowName = "Default";

  if (window) {
    baseAmount = window.base_amount;
    pricingWindowName = window.name;
  }

  // 4. Apply discount code if provided
  let discountAmount = 0;
  let discountCodeId: string | null = null;

  if (discountCode) {
    const { data: discount, error: discountError } = await supabase
      .from("discount_codes")
      .select("*")
      .eq("code", discountCode.toUpperCase())
      .eq("year", year)
      .eq("is_active", true)
      .single();

    if (discount && !discountError) {
      // Check if discount applies to this tier
      const applies = discount.applies_to === null || discount.applies_to.includes(tierName);

      // Check usage limits
      const underLimit = discount.max_uses === null || (discount.current_uses ?? 0) < discount.max_uses;

      // Check date validity
      const now = new Date();
      const validFrom = discount.valid_from ? new Date(discount.valid_from) : null;
      const validUntil = discount.valid_until ? new Date(discount.valid_until) : null;
      const inDateRange = (!validFrom || now >= validFrom) && (!validUntil || now <= validUntil);

      if (applies && underLimit && inDateRange) {
        discountCodeId = discount.id;

        switch (discount.discount_type) {
          case "fixed":
            discountAmount = discount.discount_value;
            break;
          case "percent":
            discountAmount = baseAmount * (discount.discount_value / 100);
            break;
          case "set_price":
            discountAmount = baseAmount - discount.discount_value;
            break;
        }
      }
    }
  }

  const finalAmount = Math.max(0, baseAmount - discountAmount);

  return {
    feeTierId: tier.id,
    tierName: tier.display_name,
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
) {
  const year = new Date().getFullYear();

  await db.transaction(async (tx) => {
    // Upsert fee assignment — UNIQUE(user_id, fee_type, year) handles dedup
    await tx
      .insert(feeAssignments)
      .values({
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
