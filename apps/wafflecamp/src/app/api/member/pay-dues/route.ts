import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { legacyMobileHostRequired } from "@/lib/playaos/mobile-host-response";

/** Bearer-only self aggregate; caller cannot select another member or annual context. */
export async function GET(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, false);
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);
  try {
    const year = new Date().getFullYear();
    const [dues, profile, annual, widgets, scholarship] = await Promise.all([
      supabase.from("member_dues_status").select("has_paid_base_dues").eq("user_id", user.id).maybeSingle(),
      supabase.from("profiles").select("selected_dues_tier").eq("id", user.id).maybeSingle(),
      supabase.from("member_camp_years").select("transport_mode").eq("user_id", user.id).eq("year", year).maybeSingle(),
      supabase
        .from("givebutter_widgets")
        .select("id, category, tier_key, widget_id, label, is_active, year")
        .eq("year", year)
        .eq("is_active", true),
      supabase
        .from("scholarships")
        .select("promo_code, discount_amount")
        .eq("user_id", user.id)
        .eq("status", "assigned")
        .eq("year", year)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    for (const result of [dues, profile, annual, widgets, scholarship]) {
      if (result.error) throw result.error;
    }
    return apiSuccess({
      year,
      backend: "legacy",
      hasPaidBaseDues: dues.data?.has_paid_base_dues === true,
      selectedDuesTier: profile.data?.selected_dues_tier ?? null,
      transportMode: annual.data?.transport_mode ?? null,
      widgets: widgets.data ?? [],
      scholarship: scholarship.data
        ? { promoCode: scholarship.data.promo_code, discountAmount: scholarship.data.discount_amount }
        : null,
    });
  } catch (error) {
    logError(error, { action: "member/pay-dues" });
    return apiError("Failed to fetch dues data", 500);
  }
}
