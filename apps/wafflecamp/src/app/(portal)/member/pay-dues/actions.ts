"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import type { DuesTier } from "@/lib/content";
import { getDuesTierById, getMinimumTierForTransport, isTierAllowedForTransport } from "@/lib/content";
import { ActionError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { assertLegacyBackend } from "@/lib/playaos/legacy-only";
import { createServiceClient } from "@/lib/supabase/server";

export async function saveDuesTier(tier: DuesTier): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      // Writes legacy profiles.selected_dues_tier; deferred with the Pay dues page.
      assertLegacyBackend("Pay dues");
      const user = await requireAuth();
      const supabase = createServiceClient();
      const currentYear = new Date().getFullYear();

      // Fetch transport mode from member_camp_years to enforce tier restrictions
      const { data: campYear } = await supabase
        .from("member_camp_years")
        .select("transport_mode")
        .eq("user_id", user.id)
        .eq("year", currentYear)
        .maybeSingle();

      const transportMode = (campYear as { transport_mode: string | null } | null)?.transport_mode ?? null;
      if (!isTierAllowedForTransport(tier, transportMode)) {
        const minTierId = getMinimumTierForTransport(transportMode);
        const minTierName = minTierId ? (getDuesTierById(minTierId)?.name ?? minTierId) : "required";
        throw new ActionError(`Your transport mode requires a minimum ${minTierName} tier`, "VALIDATION");
      }

      const { error } = await supabase.from("profiles").update({ selected_dues_tier: tier }).eq("id", user.id);

      if (error) {
        throw new ActionError("Failed to save tier selection", "DATABASE");
      }

      invalidate.memberPayDues();
      track(user.id, EVENTS.DUES_TIER_SELECTED, { tier });
    },
    { action: "saveDuesTier" },
  );
}
