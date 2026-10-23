import { type NextRequest, NextResponse } from "next/server";

import { authorizeCron } from "@/lib/api/cron-auth";
import { logError, logInfo } from "@/lib/errors/logger";
import { syncFailedWebhookActivities } from "@/lib/givebutter/sync-webhook-activities";

import { skipCronForPlayaosBackend } from "../guard";

export const dynamic = "force-dynamic";

/**
 * Givebutter failed webhook activity sync cron.
 *
 * Pulls failed Givebutter webhook delivery logs into `webhook_logs` for admin replay.
 * Sync is paginated with a per-run page cap; reruns every 15 minutes until the backlog clears.
 *
 * Vercel cron config (in vercel.json):
 * Runs every 15 minutes.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = authorizeCron(request, "cron:givebutter-webhook-activities");
  if (auth) return auth;

  const backendSkip = skipCronForPlayaosBackend("cron:givebutter-webhook-activities");
  if (backendSkip) return backendSkip;

  if (!process.env.GIVEBUTTER_WEBHOOK_ID?.trim()) {
    logError("GIVEBUTTER_WEBHOOK_ID not configured", { action: "cron:givebutter-webhook-activities" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  try {
    const result = await syncFailedWebhookActivities();
    if (result.inserted > 0) {
      logInfo(`Inserted ${result.inserted} failed Givebutter webhook activities; admin retry required`, {
        action: "cron:givebutter-webhook-activities",
        extra: { ...result },
      });
    }

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError(error, { action: "cron:givebutter-webhook-activities" });
    return NextResponse.json({ error: "Sync failed" }, { status: 500 });
  }
}
