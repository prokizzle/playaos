import { type NextRequest, NextResponse } from "next/server";

import { logError, logInfo, logWarning } from "@playa-os/portal-infra/errors/logger";
import { sql } from "drizzle-orm";

import { db } from "@/lib/drizzle";

const STALE_DAYS = 30;

/**
 * Draft Application Cleanup — Manual Trigger
 * Now runs via pg_cron (cron_draft_cleanup function, 2am UTC daily).
 * This route is kept as a manual trigger for admin use.
 */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    logWarning("CRON_SECRET not configured", { action: "cron:draft-cleanup" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const cutoff = new Date(Date.now() - STALE_DAYS * 24 * 60 * 60 * 1000).toISOString();

    // Atomic delete + return deleted rows for audit logging
    const deleted = await db.execute<{ id: string; user_id: string }>(sql`
      DELETE FROM applications
      WHERE status = 'draft' AND updated_at < ${cutoff}
      RETURNING id, user_id
    `);

    const rows = deleted;

    if (rows.length > 0) {
      logInfo(`Draft cleanup: deleting ${rows.length} stale drafts`, {
        action: "cron:draft-cleanup",
        extra: { draftIds: rows.map((d) => d.id), userIds: rows.map((d) => d.user_id) },
      });
    }

    return NextResponse.json({ success: true, deleted: rows.length });
  } catch (error) {
    logError(error, { action: "cron:draft-cleanup" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unknown error" }, { status: 500 });
  }
}
