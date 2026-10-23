import { type NextRequest, NextResponse } from "next/server";

import { authorizeCron } from "@/lib/api/cron-auth";
import { logError } from "@/lib/errors/logger";
import { syncTransactionReconciliation } from "@/lib/givebutter/sync-transactions";

import { skipCronForPlayaosBackend } from "../guard";

export const dynamic = "force-dynamic";

/**
 * Givebutter transaction reconciliation cron.
 *
 * Vercel cron config (in vercel.json):
 * Runs hourly.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = authorizeCron(request, "cron:givebutter-transaction-reconciliation");
  if (auth) return auth;

  const backendSkip = skipCronForPlayaosBackend("cron:givebutter-transaction-reconciliation");
  if (backendSkip) return backendSkip;

  try {
    const result = await syncTransactionReconciliation();
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError(error, { action: "cron:givebutter-transaction-reconciliation" });
    return NextResponse.json({ error: "Sync failed" }, { status: 500 });
  }
}
