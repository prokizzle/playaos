import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { DUES_TIERS, getDuesTierById, getMinimumTierForTransport, isTierAllowedForTransport } from "@/lib/content";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { legacyMobileHostRequired } from "@/lib/playaos/mobile-host-response";

const selectTierSchema = z.object({
  expectedUserId: z.string().min(1).optional(),
  tier: z.enum(["base", "standard", "supporter", "patron"]),
});

/**
 * POST /api/member/dues
 * Selects a dues tier for the authenticated member.
 * Validates transport_mode restriction against tier eligibility.
 */
export async function POST(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, false);
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = selectTierSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    if (validated.data.expectedUserId && validated.data.expectedUserId !== user.id) {
      return apiError("Account changed. Your dues selection has not been applied.", 409);
    }
    const { tier } = validated.data;

    const currentYear = new Date().getFullYear();

    // Fetch transport mode from member_camp_years to enforce tier restrictions
    const { data: campYear, error: campYearError } = await supabase
      .from("member_camp_years")
      .select("transport_mode")
      .eq("user_id", user.id)
      .eq("year", currentYear)
      .maybeSingle();
    if (campYearError) return apiError("Failed to verify transport eligibility", 500);

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("selected_dues_tier")
      .eq("id", user.id)
      .single();

    if (profileError || !profile) {
      return apiError("Profile not found", 404);
    }

    const transportMode = (campYear as { transport_mode: string | null } | null)?.transport_mode ?? null;

    if (!isTierAllowedForTransport(tier, transportMode)) {
      const minTierId = getMinimumTierForTransport(transportMode);
      const minTierName = minTierId ? (getDuesTierById(minTierId)?.name ?? minTierId) : "required";
      return apiError(`Your transport mode requires a minimum ${minTierName} tier`, 400);
    }

    // Update the selected tier
    const { error: updateError } = await supabase
      .from("profiles")
      .update({ selected_dues_tier: tier })
      .eq("id", user.id);

    if (updateError) {
      return apiError("Failed to save tier selection", 500);
    }

    const tierInfo = DUES_TIERS.find((t) => t.id === tier);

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
