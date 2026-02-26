"use server";

import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function updateFeeTier(id: string, formData: FormData): Promise<void> {
  const supabase = await createClient();

  const displayName = formData.get("display_name") as string;
  const amount = parseFloat(formData.get("amount") as string);
  const guideline = (formData.get("guideline") as string) || null;
  const description = (formData.get("description") as string) || null;

  const { error } = await supabase
    .from("fee_tiers")
    .update({ display_name: displayName, amount, guideline, description })
    .eq("id", id);

  if (error) {
    logError(error, { action: "fees" });
    return;
  }

  invalidate.settingsFees();
}

export async function createFeeTier(formData: FormData): Promise<void> {
  const supabase = await createClient();

  const name = (formData.get("name") as string)?.trim().toLowerCase().replace(/\s+/g, "_") ?? "";
  const displayName = formData.get("display_name") as string;
  const amount = parseFloat(formData.get("amount") as string);
  const guideline = (formData.get("guideline") as string) || null;
  const description = (formData.get("description") as string) || null;
  const year = new Date().getFullYear();

  if (!name || !displayName || Number.isNaN(amount)) {
    return;
  }

  const { error } = await supabase.from("fee_tiers").insert({
    name,
    display_name: displayName,
    amount,
    year,
    guideline,
    description,
  });

  if (error) {
    logError(error, { action: "fees" });
    return;
  }

  invalidate.settingsFees();
}
