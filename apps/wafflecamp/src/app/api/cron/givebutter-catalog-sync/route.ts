import { type NextRequest, NextResponse } from "next/server";

import { authorizeCron } from "@/lib/api/cron-auth";
import { logError, logInfo } from "@/lib/errors/logger";
import { syncGivebutterCatalog } from "@/lib/givebutter/sync-catalog";

import { skipCronForPlayaosBackend } from "../guard";

export const dynamic = "force-dynamic";

/**
 * Givebutter catalog sync cron.
 *
 * Vercel cron config (in vercel.json):
 * { "path": "/api/cron/givebutter-catalog-sync", "schedule": "0 3 * * *" }
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = authorizeCron(request, "cron:givebutter-catalog-sync");
  if (auth) return auth;

  const backendSkip = skipCronForPlayaosBackend("cron:givebutter-catalog-sync");
  if (backendSkip) return backendSkip;

  try {
    const result = await syncGivebutterCatalog();
    logInfo("Givebutter catalog sync cron complete", {
      action: "cron:givebutter-catalog-sync",
      extra: result,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError(error, { action: "cron:givebutter-catalog-sync" });
    return NextResponse.json({ error: "Sync failed" }, { status: 500 });
  }
}
