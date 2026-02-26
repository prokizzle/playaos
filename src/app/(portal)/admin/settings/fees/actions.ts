"use server";

import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function updateFeeTier(id: string, formData: FormData): Promise<void> {
  const supabase = await createClient();

  const displayName = formData.get("display_name") as string;
  const amount = parseFloat(formData.get("amount") as string);

  const { error } = await supabase.from("fee_tiers").update({ display_name: displayName, amount }).eq("id", id);

  if (error) {
    logError(error, { action: "fees" }); // Failed to update fee tier:", error.message);
    return;
  }

  invalidate.settingsFees();
}

export async function createFeeTier(formData: FormData): Promise<void> {
  const supabase = await createClient();

  const name = formData.get("name") as string;
  const displayName = formData.get("display_name") as string;
  const amount = parseFloat(formData.get("amount") as string);
  const year = new Date().getFullYear();

  const { error } = await supabase.from("fee_tiers").insert({ name, display_name: displayName, amount, year });

  if (error) {
    logError(error, { action: "fees" }); // Failed to create fee tier:", error.message);
    return;
  }

  invalidate.settingsFees();
}
