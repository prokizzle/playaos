import { type NextRequest, NextResponse } from "next/server";

import { authorizeCron } from "@/lib/api/cron-auth";
import { logError, logWarning } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

import { skipCronForPlayaosBackend } from "../guard";

export const dynamic = "force-dynamic";

const STALE_MS = 48 * 60 * 60 * 1000;

/**
 * Givebutter active-tier drift check cron.
 *
 * Vercel cron config (in vercel.json):
 * { "path": "/api/cron/givebutter-tier-drift-check", "schedule": "0 13 * * *" }
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = authorizeCron(request, "cron:givebutter-tier-drift-check");
  if (auth) return auth;

  const backendSkip = skipCronForPlayaosBackend("cron:givebutter-tier-drift-check");
  if (backendSkip) return backendSkip;

  const admin = createServiceClient();

  const { data: tier, error: tierError } = await admin
    .from("givebutter_active_tier")
    .select("tier, campaign_id, item_id")
    .eq("tier", "base_dues")
    .maybeSingle();

  if (tierError) {
    logError(tierError, { action: "cron:givebutter-tier-drift-check" });
    return NextResponse.json({ error: tierError.message }, { status: 500 });
  }

  if (!tier) {
    logWarning("No active Base Dues tier configured", { action: "cron:givebutter-tier-drift-check" });
    return NextResponse.json({ success: true, drift: "no_tier_configured" });
  }

  const { data: campaign, error: campaignError } = await admin
    .from("givebutter_campaigns")
    .select("status, last_synced_at")
    .eq("id", tier.campaign_id)
    .maybeSingle();

  if (campaignError) {
    logError(campaignError, { action: "cron:givebutter-tier-drift-check" });
    return NextResponse.json({ error: campaignError.message }, { status: 500 });
  }

  const lastSyncMs = campaign?.last_synced_at ? Date.now() - new Date(campaign.last_synced_at).getTime() : Infinity;
  if (campaign?.status !== "active" || lastSyncMs > STALE_MS) {
    logWarning("Active Base Dues tier drifted", {
      action: "cron:givebutter-tier-drift-check",
      extra: { campaign_id: tier.campaign_id, status: campaign?.status, lastSyncMs },
    });
    return NextResponse.json({ success: true, drift: "stale_or_inactive" });
  }

  return NextResponse.json({ success: true });
}
