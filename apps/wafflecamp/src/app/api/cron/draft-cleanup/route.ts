import { type NextRequest, NextResponse } from "next/server";

import { logError, logInfo } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

import { skipCronForPlayaosBackend } from "../guard";

const STALE_DAYS = 30;

/**
 * Expired Draft Application Cleanup Cron
 * Deletes application drafts abandoned for more than 30 days.
 * Logs applicant IDs before deletion for audit trail.
 *
 * Vercel cron config (in vercel.json):
 * { "path": "/api/cron/draft-cleanup", "schedule": "0 2 * * *" }
 */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET?.trim();

  if (!cronSecret) {
    logError("CRON_SECRET not configured", { action: "cron:draft-cleanup" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const backendSkip = skipCronForPlayaosBackend("cron:draft-cleanup");
  if (backendSkip) return backendSkip;

  try {
    const cutoff = new Date(Date.now() - STALE_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const admin = createServiceClient();

    const { data: rows, error } = await admin
      .from("applications")
      .delete()
      .eq("status", "draft")
      .lt("updated_at", cutoff)
      .select("id, user_id");

    if (error) throw error;

    const deleted = rows ?? [];

    if (deleted.length > 0) {
      logInfo(`Draft cleanup: deleting ${deleted.length} stale drafts`, {
        action: "cron:draft-cleanup",
        extra: { draftIds: deleted.map((d) => d.id), userIds: deleted.map((d) => d.user_id) },
      });
    }

    return NextResponse.json({ success: true, deleted: deleted.length });
  } catch (error) {
    logError(error, { action: "cron:draft-cleanup" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unknown error" }, { status: 500 });
  }
}
