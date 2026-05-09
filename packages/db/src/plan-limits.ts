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

import { and, count, type ExtractTablesWithRelations, eq, gte, inArray, sql } from "drizzle-orm";
import type { PgTransaction } from "drizzle-orm/pg-core";
import type { PostgresJsQueryResultHKT } from "drizzle-orm/postgres-js";

import { type DbSchema, db } from "./client";
import { getPlanLimitNoun } from "./plan-limit-nouns";
import { PLANS, type PlanDefinition } from "./plans";
import { notificationLog, organizations, profiles } from "./schema/schema";

/** Drizzle transaction type — pass as `tx` to run queries inside an open transaction. */
export type Tx = PgTransaction<PostgresJsQueryResultHKT, DbSchema, ExtractTablesWithRelations<DbSchema>>;

// Re-exported so `import { getPlanLimitNoun } from "@playa-os/db"` keeps
// working for any callsite that doesn't need the dedicated browser-safe
// subpath. The pure helper itself lives in ./plan-limit-nouns so it can
// be consumed without importing the DB client.
export { getPlanLimitNoun };

export type LimitName = "members" | "admins" | "broadcasts" | "customDomain";

export interface PlanLimitErrorDetails {
  limitName: string;
  currentCount: number;
  maxAllowed: number;
  planName: string;
}

/**
 * Thrown when an org has exceeded one of its plan tier's limits. Carries
 * `code: "PLAN_LIMIT"` and the same `extra` shape as the portal's
 * ActionError descendants — `categorizeError` in the portal's
 * withErrorHandling recognizes it via duck-typing without an inheritance
 * dependency on portal-only classes.
 */
export class PlanLimitError extends Error {
  readonly code = "PLAN_LIMIT" as const;
  readonly extra: PlanLimitErrorDetails;
  readonly limitName: string;
  readonly currentCount: number;
  readonly maxAllowed: number;
  readonly planName: string;

  constructor(details: PlanLimitErrorDetails) {
    const noun = getPlanLimitNoun(details.limitName, details.maxAllowed);
    super(`Your ${details.planName} plan allows ${details.maxAllowed} ${noun}. Upgrade your plan to add more.`);
    this.name = "PlanLimitError";
    this.extra = details;
    this.limitName = details.limitName;
    this.currentCount = details.currentCount;
    this.maxAllowed = details.maxAllowed;
    this.planName = details.planName;
  }
}

/**
 * Single source of truth for which profile statuses count against an org's
 * `members` plan limit. Mirrors the predicate used by countUsage() so callers
 * deciding *whether* to invoke checkPlanLimit("members") can't drift from
 * what the gate actually counts. Re-export so insert callsites can short-
 * circuit before paying the gate's two queries when status doesn't matter.
 */
export const MEMBER_CAP_STATUSES = ["approved", "active"] as const;

export function statusCountsAgainstMemberCap(status: string): boolean {
  return (MEMBER_CAP_STATUSES as readonly string[]).includes(status);
}

/**
 * Single source of truth for which profile statuses count against an org's
 * `admins` plan limit — mirrors MEMBER_CAP_STATUSES. Non-approved/non-active
 * admin-role profiles (e.g. registered, pending, inactive, rejected) don't
 * consume an admin slot until the profile is approved or active. Callers use this predicate to short-circuit before
 * calling checkPlanLimit("admins") when the status wouldn't count; countUsage
 * uses the same set so the two can never drift.
 */
export const ADMIN_CAP_STATUSES = ["approved", "active"] as const;

export function statusCountsAgainstAdminCap(status: string): boolean {
  return (ADMIN_CAP_STATUSES as readonly string[]).includes(status);
}

/** Check whether an org has exceeded a plan limit. Throws PlanLimitError if exceeded.
 *  Pass `tx` to run the queries inside an existing transaction (required when using runWithCapGate). */
export async function checkPlanLimit(orgId: string, limitName: LimitName, tx?: Tx): Promise<void> {
  const q = tx ?? db;
  // Sequential: the org lookup determines whether we need a count at all.
  // The Network tier has Infinity caps (and `customDomain: true`), so for
  // those plans we want to short-circuit before paying for COUNT(*) on the
  // profiles/notification_log tables. A parallel form would force the count
  // even for unlimited tiers, regressing perf on the highest-volume orgs.
  const org = await q.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { plan: true },
  });

  const planId = org?.plan ?? "free";
  const plan = PLANS[planId] ?? PLANS.free;

  // Boolean gate for customDomain
  if (limitName === "customDomain") {
    if (!plan.customDomain) {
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
 * Acquires the org-level row lock without running any cap check. Use when the
 * cap-check logic is conditional on data read inside the lock — the caller
 * reads the current row, decides whether checkPlanLimit is needed, and calls
 * it explicitly with the `tx` handle. This prevents TOCTOU races where the
 * promotion/cap-delta decision was made from stale pre-lock data.
 */
export async function runWithOrgLock<T>(orgId: string, action: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    // Row-level lock on the org — all concurrent cap mutations for this org
    // block here until the first one commits, then re-read the updated count.
    const [orgRow] = await tx.execute(sql`SELECT id FROM ${organizations} WHERE id = ${orgId} FOR UPDATE`);
    if (!orgRow) throw new Error(`Organization not found: ${orgId}`);
    return action(tx as Tx);
  });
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

async function countUsage(orgId: string, limitName: LimitName, q: typeof db | Tx): Promise<number> {
  switch (limitName) {
    case "members": {
      const [row] = await q
        .select({ count: count() })
        .from(profiles)
        .where(and(eq(profiles.orgId, orgId), inArray(profiles.status, MEMBER_CAP_STATUSES)));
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
            inArray(profiles.status, ADMIN_CAP_STATUSES),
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
