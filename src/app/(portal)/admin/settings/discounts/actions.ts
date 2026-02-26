"use server";

import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function createDiscountCode(formData: FormData): Promise<void> {
  const supabase = await createClient();

  const code = (formData.get("code") as string).toUpperCase();
  const description = formData.get("description") as string;
  const discountType = formData.get("discount_type") as string;
  const discountValue = parseFloat(formData.get("discount_value") as string);
  const maxUses = formData.get("max_uses") ? parseInt(formData.get("max_uses") as string, 10) : null;
  const validFrom = (formData.get("valid_from") as string) || null;
  const validUntil = (formData.get("valid_until") as string) || null;
  const year = new Date().getFullYear();

  const { error } = await supabase.from("discount_codes").insert({
    code,
    description,
    discount_type: discountType,
    discount_value: discountValue,
    max_uses: maxUses,
    valid_from: validFrom,
    valid_until: validUntil,
    year,
  });

  if (error) {
    logError(error, { action: "discounts" }); // Failed to create discount code:", error.message);
    return;
  }

  invalidate.settingsDiscounts();
}

export async function toggleDiscountCode(id: string, isActive: boolean): Promise<void> {
  const supabase = await createClient();

  const { error } = await supabase.from("discount_codes").update({ is_active: isActive }).eq("id", id);

  if (error) {
    logError(error, { action: "discounts" }); // Failed to toggle discount code:", error.message);
    return;
  }

  invalidate.settingsDiscounts();
}
