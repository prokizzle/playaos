import { NextResponse } from "next/server";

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
