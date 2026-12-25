/**
 * Per-org plan-limit gate. Single source of truth for whether an org can
 * add another member / admin / broadcast / custom-domain feature.
 *
 * Lives in @playa-os/db so both the portal app and the services/api Hono
 * server can call it. The portal's `src/lib/gates/plan-limits.ts` is now
 * a compat re-export.
 *
 * The PlanLimitError this throws is duck-type-compatible with the portal's
 * ActionError shape (carries `code: "PLAN_LIMIT"` + an `extra` payload), so
 * `withErrorHandling` in `src/lib/errors/handler.ts` recognizes it and maps
 * it to the right Result shape without requiring class-inheritance from
 * portal-only code.
 */

import { and, count, eq, gte, inArray } from "drizzle-orm";

import { dbAdmin } from "./client";
import { runWithOrgLock } from "./org-lock";
import { PlanLimitError, type PlanLimitErrorDetails } from "./plan-limit-error";
import { getPlanLimitNoun } from "./plan-limit-nouns";
import { PLANS, type PlanDefinition, toPlanId } from "./plans";
import { ACTIVE_PROFILE_STATUSES } from "./profile-status";
import { notificationLog, organizations, profiles } from "./schema/schema";
import type { Tx } from "./tx";

// Re-exported so `import { getPlanLimitNoun } from "@playa-os/db"` keeps
// working for any callsite that doesn't need the dedicated browser-safe
// subpath. The pure helper itself lives in ./plan-limit-nouns so it can
// be consumed without importing the DB client.
export { getPlanLimitNoun };

export type LimitName = "members" | "admins" | "broadcasts" | "customDomain" | "campScopedMarketplace";

export { PlanLimitError, type PlanLimitErrorDetails };

/** Check whether an org has exceeded a plan limit. Throws PlanLimitError if exceeded.
 *  Pass `tx` to run the queries inside an existing transaction (required when using runWithCapGate). */
export async function checkPlanLimit(orgId: string, limitName: LimitName, tx?: Tx): Promise<void> {
  const q = tx ?? dbAdmin;
  // Sequential: the org lookup determines whether we need a count at all.
  // The Network tier has Infinity caps (and `customDomain: true`), so for
  // those plans we want to short-circuit before paying for COUNT(*) on the
  // profiles/notification_log tables. A parallel form would force the count
  // even for unlimited tiers, regressing perf on the highest-volume orgs.
  const org = await q.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { plan: true },
  });

  const planId = toPlanId(org?.plan);
  const plan = PLANS[planId];

  // Boolean gate for customDomain
  if (limitName === "customDomain") {
    if (!plan.customDomain) {
      throw new PlanLimitError({ limitName, currentCount: 0, maxAllowed: 0, planName: plan.name });
    }
    return;
  }

  // Boolean gate for the camp-scoped members-only marketplace (M5, paid feature).
  if (limitName === "campScopedMarketplace") {
    if (!plan.campScopedMarketplace) {
      throw new PlanLimitError({ limitName, currentCount: 0, maxAllowed: 0, planName: plan.name });
    }
    return;
  }

  // Infinity means unlimited — skip the count entirely.
  const max = getLimitValue(plan, limitName);
  if (max === Number.POSITIVE_INFINITY) return;

  const currentCount = await countUsage(orgId, limitName, q);
  if (currentCount >= max) {
    throw new PlanLimitError({ limitName, currentCount, maxAllowed: max, planName: plan.name });
  }
}

/**
 * Atomically gate a cap-consuming write behind a plan limit check.
 * Opens a transaction, takes SELECT FOR UPDATE on the org row (serialising
 * all concurrent requests for the same org), runs one or more cap checks
 * inside the lock, then hands a transaction handle to the caller's action.
 *
 * Usage:
 *   await runWithCapGate(orgId, "members", (tx) =>
 *     tx.update(profiles).set({ status }).where(...),
 *   );
 */
export async function runWithCapGate<T>(
  orgId: string,
  limitNames: LimitName | LimitName[],
  action: (tx: Tx) => Promise<T>,
): Promise<T> {
  const names = Array.isArray(limitNames) ? limitNames : [limitNames];
  return runWithOrgLock(orgId, async (tx) => {
    for (const name of names) {
      await checkPlanLimit(orgId, name, tx);
    }
    return action(tx);
  });
}

function getLimitValue(plan: PlanDefinition, limitName: LimitName): number {
  switch (limitName) {
    case "members":
      return plan.maxMembers;
    case "admins":
      return plan.maxAdmins;
    case "broadcasts":
      return plan.maxBroadcasts;
    default:
      return 0;
  }
}

async function countUsage(orgId: string, limitName: LimitName, q: typeof dbAdmin | Tx): Promise<number> {
  switch (limitName) {
    case "members": {
      const [row] = await q
        .select({ count: count() })
        .from(profiles)
        .where(and(eq(profiles.orgId, orgId), inArray(profiles.status, ACTIVE_PROFILE_STATUSES)));
      return row?.count ?? 0;
    }
    case "admins": {
      const [row] = await q
        .select({ count: count() })
        .from(profiles)
        .where(
          and(
            eq(profiles.orgId, orgId),
            inArray(profiles.role, ["admin", "super_admin"]),
            inArray(profiles.status, ACTIVE_PROFILE_STATUSES),
          ),
        );
      return row?.count ?? 0;
    }
    case "broadcasts": {
      // UTC month boundary — DB createdAt timestamps are UTC, so computing
      // the boundary in local time would shift the count window by hours
      // on non-UTC servers (yielding under- or over-counts at month rollover).
      const now = new Date();
      const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
      const [row] = await q
        .select({ count: count() })
        .from(notificationLog)
        .where(
          and(
            eq(notificationLog.orgId, orgId),
            eq(notificationLog.category, "admin_broadcast"),
            eq(notificationLog.status, "sent"),
            gte(notificationLog.createdAt, startOfMonth.toISOString()),
          ),
        );
      return row?.count ?? 0;
    }
    default:
      return 0;
  }
}
