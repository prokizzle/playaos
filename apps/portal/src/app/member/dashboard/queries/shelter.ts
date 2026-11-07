import { dbAdmin } from "@playa-os/db/client";
import { shelterAssignments, shelters } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, type SQL, sql } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * The shelters a rendered scope owns, the member shelter page's rule: the event's own shelters, or
 * on the annual path the year's event-less shelters. Another event's shelter never counts.
 */
function shelterScope(scope: RenderableEventScope): SQL {
  if (scope.kind === "event") return eq(shelters.eventId, scope.event.id);
  return sql`(${shelters.eventId} is null and ${shelters.year} = ${scope.year})`;
}

/**
 * The member's shelter assignment in the rendered scope, or null. Swallows DB errors and logs them
 * — a missing assignment must not break the dashboard.
 */
export async function getCurrentShelterAssignment(
  userId: string,
  orgId: string,
  scope: RenderableEventScope,
): Promise<{ id: string; shelterYear: number | null } | null> {
  try {
    // Filter the shelter's scope in the WHERE rather than fetching limit(1) and post-checking —
    // the assignment table has no year of its own, so an out-of-scope row could win the limit and
    // hide the in-scope one.
    const rows = await dbAdmin
      .select({ id: shelterAssignments.id, shelterYear: shelters.year })
      .from(shelterAssignments)
      .innerJoin(shelters, and(eq(shelterAssignments.shelterId, shelters.id), eq(shelters.orgId, orgId)))
      .where(and(eq(shelterAssignments.userId, userId), eq(shelterAssignments.orgId, orgId), shelterScope(scope)))
      .limit(1);
    return rows[0] ?? null;
  } catch (err) {
    logError(err, { action: "dashboard.shelterAssignment", userId });
    return null;
  }
}
