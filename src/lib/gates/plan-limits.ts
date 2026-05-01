import { and, count, eq, gte, inArray } from "drizzle-orm";

import { PLANS } from "@/config/plans";
import { db } from "@/lib/drizzle";
import { notificationLog, organizations, profiles } from "@/lib/drizzle/schema/schema";
import { PlanLimitError } from "@/lib/errors/errors";

type LimitName = "members" | "admins" | "broadcasts" | "customDomain";

/** Check whether an org has exceeded a plan limit. Throws PlanLimitError if exceeded. */
export async function checkPlanLimit(orgId: string, limitName: LimitName): Promise<void> {
  const org = await db.query.organizations.findFirst({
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

  // Infinity means unlimited
  const max = getLimitValue(plan, limitName);
  if (max === Infinity) return;

  const currentCount = await countUsage(orgId, limitName);
  if (currentCount >= max) {
    throw new PlanLimitError({ limitName, currentCount, maxAllowed: max, planName: plan.name });
  }
}

function getLimitValue(plan: (typeof PLANS)[string], limitName: LimitName): number {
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

async function countUsage(orgId: string, limitName: LimitName): Promise<number> {
  switch (limitName) {
    case "members": {
      const [row] = await db
        .select({ count: count() })
        .from(profiles)
        .where(and(eq(profiles.orgId, orgId), inArray(profiles.status, MEMBER_CAP_STATUSES)));
      return row?.count ?? 0;
    }
    case "admins": {
      const [row] = await db
        .select({ count: count() })
        .from(profiles)
        .where(and(eq(profiles.orgId, orgId), inArray(profiles.role, ["admin", "super_admin"])));
      return row?.count ?? 0;
    }
    case "broadcasts": {
      const startOfMonth = new Date();
      startOfMonth.setDate(1);
      startOfMonth.setHours(0, 0, 0, 0);
      const [row] = await db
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
