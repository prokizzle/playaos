import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { isTierAllowedForTransport } from "@/lib/content";
import { getDuesTiers } from "@/lib/dues-tiers";
import { logError } from "@/lib/errors/logger";

const selectTierSchema = z.object({
  tier: z.string().min(1),
});

/**
 * POST /api/member/dues
 * Selects a dues tier for the authenticated member.
 * Validates transport_mode restriction against tier eligibility.
 */
export async function POST(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = selectTierSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const { tier } = validated.data;
    const currentYear = new Date().getFullYear();
    const tiers = await getDuesTiers(currentYear);
    if (!tiers.some((t) => t.id === tier)) {
      return apiError("Invalid tier", 400);
    }

    // Fetch transport mode from member_camp_years to enforce tier restrictions
    const { data: campYear } = await supabase
      .from("member_camp_years")
      .select("transport_mode")
      .eq("user_id", user.id)
      .eq("year", currentYear)
      .maybeSingle();

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("selected_dues_tier")
      .eq("id", user.id)
      .single();

    if (profileError || !profile) {
      return apiError("Profile not found", 404);
    }

    const transportMode = (campYear as { transport_mode: string | null } | null)?.transport_mode ?? null;

    if (!isTierAllowedForTransport(tier, transportMode, tiers)) {
      return apiError("Your transport mode requires a minimum Supporter tier", 400);
    }

    // Update the selected tier
    const { error: updateError } = await supabase
      .from("profiles")
      .update({ selected_dues_tier: tier } as Record<string, unknown>)
      .eq("id", user.id);

    if (updateError) {
      return apiError("Failed to save tier selection", 500);
    }

    const tierInfo = tiers.find((t) => t.id === tier);

    return apiSuccess({
      selectedTier: tier,
      tierName: tierInfo?.name ?? tier,
      amount: tierInfo?.amount ?? 0,
    });
  } catch (error) {
    logError(error, { action: "member/dues" });
    return apiError("Failed to select dues tier", 500);
  }
}
