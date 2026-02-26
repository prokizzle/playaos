"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import type { DuesTier } from "@/lib/content";
import { isTierAllowedForTransport } from "@/lib/content";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

export async function saveDuesTier(userId: string, tier: DuesTier) {
  const supabase = createServiceClient();
  const currentYear = new Date().getFullYear();

  // Fetch transport mode from member_camp_years to enforce tier restrictions
  const { data: campYear } = await supabase
    .from("member_camp_years")
    .select("transport_mode")
    .eq("user_id", userId)
    .eq("year", currentYear)
    .maybeSingle();

  if (!isTierAllowedForTransport(tier, (campYear as { transport_mode: string | null } | null)?.transport_mode)) {
    return { error: "Your transport mode requires a minimum Supporter tier" };
  }

  const { error } = await supabase
    .from("profiles")
    .update({ selected_dues_tier: tier } as Record<string, unknown>)
    .eq("id", userId);

  if (error) {
    logError(error, { action: "saveDuesTier" });
    return { error: "Failed to save tier selection" };
  }

  invalidate.memberPayDues();
  track(userId, EVENTS.DUES_TIER_SELECTED, { tier });
  return { success: true };
}
