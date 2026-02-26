"use server";

import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function updatePricingWindow(id: string, formData: FormData): Promise<void> {
  const supabase = await createClient();

  const name = formData.get("name") as string;
  const startsAt = formData.get("starts_at") as string;
  const endsAt = formData.get("ends_at") as string;
  const baseAmount = parseFloat(formData.get("base_amount") as string);
  const minAmount = formData.get("min_amount") ? parseFloat(formData.get("min_amount") as string) : null;
  const maxAmount = formData.get("max_amount") ? parseFloat(formData.get("max_amount") as string) : null;

  const { error } = await supabase
    .from("pricing_windows")
    .update({
      name,
      starts_at: startsAt,
      ends_at: endsAt,
      base_amount: baseAmount,
      min_amount: minAmount,
      max_amount: maxAmount,
    })
    .eq("id", id);

  if (error) {
    logError(error, { action: "pricing" }); // Failed to update pricing window:", error.message);
    return;
  }

  invalidate.settingsPricing();
}

export async function createPricingWindow(formData: FormData): Promise<void> {
  const supabase = await createClient();

  const feeTierId = formData.get("fee_tier_id") as string;
  const name = formData.get("name") as string;
  const startsAt = formData.get("starts_at") as string;
  const endsAt = formData.get("ends_at") as string;
  const baseAmount = parseFloat(formData.get("base_amount") as string);
  const year = new Date().getFullYear();

  const { error } = await supabase.from("pricing_windows").insert({
    fee_tier_id: feeTierId,
    name,
    starts_at: startsAt,
    ends_at: endsAt,
    base_amount: baseAmount,
    year,
  });

  if (error) {
    logError(error, { action: "pricing" }); // Failed to create pricing window:", error.message);
    return;
  }

  invalidate.settingsPricing();
}
