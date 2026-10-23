import { type NextRequest, NextResponse } from "next/server";

import { sendKitchenBriefing } from "@/lib/email/send-kitchen-briefing";
import { logError } from "@/lib/errors/logger";

import { skipCronEmailsInPreview, skipCronForPlayaosBackend } from "../guard";

/**
 * Kitchen Prep Briefing Cron
 * Scheduled to run at 4 AM daily to send AI-generated kitchen prep briefing.
 *
 * Vercel cron config (in vercel.json):
 * { "path": "/api/cron/kitchen-briefing", "schedule": "0 4 * * *" }
 */
export async function GET(request: NextRequest) {
  const skip = skipCronEmailsInPreview("cron:kitchen-briefing");
  if (skip) return skip;

  // Verify cron secret
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET?.trim();

  if (!cronSecret) {
    logError("CRON_SECRET not configured", { action: "cron:kitchen-briefing" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const backendSkip = skipCronForPlayaosBackend("cron:kitchen-briefing");
  if (backendSkip) return backendSkip;

  try {
    const result = await sendKitchenBriefing();

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    logError(error, { action: "cron:kitchen-briefing" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unknown error" }, { status: 500 });
  }
}
