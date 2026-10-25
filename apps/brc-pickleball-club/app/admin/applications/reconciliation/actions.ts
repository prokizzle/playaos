"use server";
import * as Sentry from "@sentry/nextjs";
import { getSession } from "@/lib/playaos/session";
import { readAdminCampYear } from "@/lib/playaos/admin-context";
import { listAll } from "@/lib/playaos/pagination";
import { listSheetdbRows } from "@/lib/sheetdb/read";
import { planReconciliation } from "@/lib/reconciliation/plan";

export async function loadReconciliationReport() {
  const ctx = await getSession();
  if (!ctx) return { ok: false as const, error: "Administrator access required." };
  try {
    const year = await readAdminCampYear(ctx);
    const [source, applications, members] = await Promise.all([
      listSheetdbRows(),
      listAll((cursor) => ctx.client.admin.applications.list({ year, cursor })),
      listAll((cursor) => ctx.client.members.list({ cursor })),
    ]);
    return {
      ok: true as const,
      plan: planReconciliation({ source, applications, members, orgId: ctx.claims.orgId, year }),
    };
  } catch {
    Sentry.captureMessage("Reconciliation source read failed", {
      level: "warning",
      tags: { kind: "playaos", op: "reconciliation-read", code: "RECONCILIATION_SOURCE_UNAVAILABLE" },
    });
    return {
      ok: false as const,
      error: "Reconciliation sources are unavailable or invalid. No report or changes were produced. Retry the read.",
    };
  }
}
