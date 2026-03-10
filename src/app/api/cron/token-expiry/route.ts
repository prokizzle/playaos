import { type NextRequest, NextResponse } from "next/server";

import { addMinutes } from "date-fns";
import { sql } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import { refreshAccessToken } from "@/lib/google/config";
import { GoogleAuthError } from "@/lib/google/errors";

const EXPIRY_WINDOW_DAYS = 7;
const PROACTIVE_REFRESH_HOURS = 48;

type ExpiringToken = {
  user_id: string;
  refresh_token: string;
  token_expires_at: string;
  first_name: string | null;
  email: string;
};

/**
 * Google OAuth Token Expiry Check Cron
 * Proactively refreshes tokens expiring within 48h. Email notifications
 * are handled by a third-party service; this cron only performs refresh.
 *
 * Vercel cron config (in vercel.json):
 * { "path": "/api/cron/token-expiry", "schedule": "0 6 * * *" }
 */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    logWarning("CRON_SECRET not configured", { action: "cron:token-expiry" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const now = new Date();
    const windowEnd = new Date(now.getTime() + EXPIRY_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();

    const rows = (
      await db.execute<ExpiringToken>(sql`
      SELECT gt.user_id, gt.refresh_token, gt.token_expires_at, p.first_name, p.email
      FROM admin_google_tokens gt
      JOIN profiles p ON p.id = gt.user_id
      WHERE gt.token_expires_at <= ${windowEnd}
        AND p.email IS NOT NULL
    `)
    ).rows;

    const tokenCount = rows.length;

    const expiryMsg = `Token expiry check: ${tokenCount} token(s) expiring within ${EXPIRY_WINDOW_DAYS} days`;
    const expiryCtx = { action: "cron:token-expiry", extra: { tokenCount, windowDays: EXPIRY_WINDOW_DAYS } };
    if (tokenCount > 0) {
      logWarning(expiryMsg, expiryCtx);
    } else {
      logInfo(expiryMsg, expiryCtx);
    }

    if (tokenCount === 0) {
      return NextResponse.json({ success: true, expiring: 0, refreshed: 0 });
    }

    let refreshed = 0;
    const proactiveThreshold = new Date(now.getTime() + PROACTIVE_REFRESH_HOURS * 60 * 60 * 1000);

    const results = await Promise.allSettled(
      rows.map(async (row) => {
        const expiresAt = new Date(row.token_expires_at);
        const withinProactiveWindow = expiresAt <= proactiveThreshold;

        if (withinProactiveWindow && row.refresh_token?.trim()) {
          try {
            const tokens = await refreshAccessToken(row.refresh_token);
            const newExpiresAt = addMinutes(now, Math.floor(tokens.expires_in / 60) - 5);

            await db.execute(sql`
              UPDATE admin_google_tokens
              SET access_token = ${tokens.access_token},
                  token_expires_at = ${newExpiresAt.toISOString()}
                  ${tokens.refresh_token ? sql`, refresh_token = ${tokens.refresh_token}` : sql``}
              WHERE user_id = ${row.user_id}
            `);

            refreshed++;
            logInfo(`Proactively refreshed token for ${row.email}`, {
              action: "cron:token-expiry.refresh",
              extra: { userId: row.user_id },
            });
          } catch (err) {
            const isInvalidGrant = err instanceof GoogleAuthError && err.code === "INVALID_GRANT";
            logWarning(`Proactive refresh failed for ${row.email}: ${isInvalidGrant ? "invalid_grant" : "unknown"}`, {
              action: "cron:token-expiry.refresh",
              extra: { userId: row.user_id, code: isInvalidGrant ? "INVALID_GRANT" : "REFRESH_FAILED" },
            });
          }
        }
      }),
    );

    for (const [index, result] of results.entries()) {
      if (result.status === "rejected") {
        const row = rows[index];
        logError(result.reason, {
          action: "cron:token-expiry.process",
          extra: { adminEmail: row?.email, userId: row?.user_id },
        });
      }
    }

    return NextResponse.json({
      success: true,
      expiring: tokenCount,
      refreshed,
    });
  } catch (error) {
    logError(error, { action: "cron:token-expiry" });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
