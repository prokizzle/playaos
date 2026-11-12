import { dbAdmin } from "@playa-os/db/client";
import { getAnnualMemberDuesStatus } from "@playa-os/db/queries";
import { eventMemberDuesStatus } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * Whether the member has paid their base dues for the rendered scope (ADR-132).
 *
 * - Event: the event's own dues ledger (`event_member_dues_status`). The view has rows only for
 *   participants, so a member outside the event reads as unpaid.
 * - Annual: the scope year's annual dues lines (`getAnnualMemberDuesStatus`), bound to the scope's
 *   year rather than the clock's. The `member_dues_status` view pins the org's latest active year,
 *   so it has no row for any other year (playa-0i3qp.11.123).
 *
 * Returns false (not throwing) when no row exists.
 */
export async function hasPaidBaseDues(userId: string, orgId: string, scope: RenderableEventScope): Promise<boolean> {
  if (scope.kind === "event") {
    const view = eventMemberDuesStatus;
    const rows = await dbAdmin
      .select({ hasPaidBaseDues: view.hasPaidBaseDues })
      .from(view)
      .where(and(eq(view.orgId, orgId), eq(view.eventId, scope.event.id), eq(view.userId, userId)))
      .limit(1);
    return rows[0]?.hasPaidBaseDues === true;
  }
  const row = await getAnnualMemberDuesStatus(orgId, userId, scope.year);
  return row?.hasPaidBaseDues === true;
}
