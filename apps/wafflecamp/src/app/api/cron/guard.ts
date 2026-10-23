import { NextResponse } from "next/server";

import { logInfo } from "@/lib/errors/logger";
import { globalBackend } from "@/lib/playaos/flag";

/**
 * Returns a JSON response to skip the cron job in non-production environments.
 * Returns `null` in production, meaning the job should proceed.
 *
 * Usage:
 * ```ts
 * const skip = skipCronEmailsInPreview("cron:my-job");
 * if (skip) return skip;
 * ```
 */
export function skipCronEmailsInPreview(action: string): NextResponse | null {
  const env = process.env.VERCEL_ENV;
  if (env && env !== "production") {
    return NextResponse.json({
      success: true,
      skipped: true,
      reason: `emails_disabled_in_${env}`,
      action,
    });
  }
  return null;
}

/**
 * Skips a cron job when `PLAYAOS_BACKEND=playaos` (ADR-086/095). Every cron here
 * reads, writes, or sends from the legacy database; once PlayaOS owns the data
 * the PlayaOS schedulers do this work, so running both would split data and send
 * duplicate emails. Returns `null` under `legacy`, meaning the job should proceed.
 *
 * Under legacy, LEGACY_WRITE_FREEZE pauses the job with retryable 503 before work.
 * Call it immediately after the cron auth check, so an unauthenticated caller
 * still gets 401 rather than learning the backend:
 * ```ts
 * const backendSkip = skipCronForPlayaosBackend("cron:my-job");
 * if (backendSkip) return backendSkip;
 * ```
 * `backend-gate-coverage.test.ts` fails if a cron route does not call it.
 */
export function skipCronForPlayaosBackend(action: string): NextResponse | null {
  const backend = globalBackend();
  if (backend !== "playaos") {
    if (process.env.LEGACY_WRITE_FREEZE === "true") {
      return NextResponse.json(
        { success: false, code: "LEGACY_WRITE_FREEZE", action },
        { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "3600" } },
      );
    }
    return null;
  }
  logInfo("Cron skipped: PlayaOS backend owns this job", {
    action,
    extra: { event: "cron_skipped", reason: "backend=playaos", backend },
  });
  return NextResponse.json({ success: true, skipped: true, reason: "backend=playaos", action });
}
