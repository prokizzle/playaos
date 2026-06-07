import { type NextRequest, NextResponse } from "next/server";

import { processDueRetries } from "@playa-os/portal-data/email/retry-executor";

/**
 * Hourly cron: retry eligible failed email deliveries.
 *
 * GET /api/cron/email-retry
 *
 * Secured by CRON_SECRET header. Vercel Cron Jobs hit this endpoint.
 * The retry executor uses an advisory lock to prevent concurrent runs.
 */
export async function GET(request: NextRequest) {
  const secret = request.headers.get("x-cron-secret") ?? request.headers.get("authorization")?.replace("Bearer ", "");
  const expected = process.env.CRON_SECRET;

  if (!expected || secret !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const count = await processDueRetries();

  return NextResponse.json({ ok: true, retried: count });
}
