import { isRvType, type ShelterType } from "@/lib/contracts/shelters";
import { createClient, createServiceClient } from "@/lib/supabase/server";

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

export async function calculateMemberFees(
  _memberId: string,
  shelterType: string | null,
  rvAmperage: number | null,
  _legacyDiscountCode: string | null,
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

  const discountAmount = 0;
  const finalAmount = Math.max(0, baseAmount - discountAmount);

  return {
    feeTierId: tier.id,
    tierName: tier.display_name,
    baseAmount,
    discountAmount,
    finalAmount,
    pricingWindow: pricingWindowName,
    discountCodeId: null,
  };
}

export async function updateUserFees(
  userId: string,
  feeTierId: string,
  _amountOwed: number,
  _legacyDiscountCodeId: string | null,
  feeType: "base" | "addon" = "base",
) {
  const year = new Date().getFullYear();

  const admin = createServiceClient();

  // Upsert fee assignment — UNIQUE(user_id, fee_type, year) handles dedup
  const { error: e1 } = await admin.from("fee_assignments").upsert(
    {
      user_id: userId,
      year,
      fee_tier_id: feeTierId,
      fee_type: feeType,
      assigned_at: new Date().toISOString(),
    },
    { onConflict: "user_id,fee_type,year" },
  );
  if (e1) throw new Error(`Failed to insert fee assignment: ${e1.message}`);
}

// Alias for backward compatibility
export const updateMemberFees = updateUserFees;
