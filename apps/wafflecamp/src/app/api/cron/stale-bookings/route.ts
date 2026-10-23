import { type NextRequest, NextResponse } from "next/server";

import { logError, logInfo } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

import { skipCronForPlayaosBackend } from "../guard";

/**
 * Stale Interview Bookings Cleanup Cron
 * Expires confirmed bookings whose scheduled time has passed,
 * and reverts the corresponding application status so applicants
 * can re-enter the interview pipeline.
 *
 * Vercel cron config (in vercel.json):
 * { "path": "/api/cron/stale-bookings", "schedule": "0 3 * * *" }
 */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET?.trim();

  if (!cronSecret) {
    logError("CRON_SECRET not configured", { action: "cron:stale-bookings" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const backendSkip = skipCronForPlayaosBackend("cron:stale-bookings");
  if (backendSkip) return backendSkip;

  try {
    const now = new Date().toISOString();
    const admin = createServiceClient();

    // Expire confirmed bookings past their end time, return application IDs
    const { data: expiredRows, error: expireError } = await admin
      .from("interview_bookings")
      .update({ status: "expired" })
      .eq("status", "confirmed")
      .lt("ends_at", now)
      .select("id, application_id");

    if (expireError) throw expireError;

    const expired = expiredRows ?? [];
    if (expired.length === 0) {
      return NextResponse.json({ success: true, expired: 0, reverted: 0 });
    }

    // Revert application statuses from 'interview_scheduled' to 'invite_sent'
    const appIds = expired.map((r) => r.application_id);
    const { data: revertedRows, error: revertError } = await admin
      .from("applications")
      .update({ status: "invite_sent" })
      .in("id", appIds)
      .eq("status", "interview_scheduled")
      .select("id");

    if (revertError) throw revertError;

    const reverted = revertedRows?.length ?? 0;

    logInfo(`Stale bookings cron: ${expired.length} expired, ${reverted} applications reverted`, {
      action: "cron:stale-bookings",
    });

    return NextResponse.json({ success: true, expired: expired.length, reverted });
  } catch (error) {
    logError(error, { action: "cron:stale-bookings" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unknown error" }, { status: 500 });
  }
}
