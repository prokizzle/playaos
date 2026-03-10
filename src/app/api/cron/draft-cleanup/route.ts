import { type NextRequest, NextResponse } from "next/server";

import { sql } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { logError, logInfo, logWarning } from "@/lib/errors/logger";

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

    const rows = deleted.rows;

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
