/**
 * Auto-assignment of an interviewer for an invite (playa-0i3qp.11.2.41).
 *
 * This replaces the SQL function `get_next_interviewer()`, which filtered on `current_org_id()`. That
 * is a JWT claim, and `dbAdmin` sessions and browser sessions do not carry it, so the function
 * returned NULL on every server path and auto-assignment never worked. The org is now passed in.
 *
 * The rule is unchanged: pick an admin of the org (`role = 'admin'`; super admins and
 * `interviewers.is_active` are not considered), with the fewest pending invites
 * (`invite_sent`, `interview_scheduled`), then the one assigned least recently. Two fixes:
 * - The load counts the application's own scope (ADR-132), not the server clock's year: the
 *   event's applications when it has one, else that year's annual applications.
 * - Ties go to the lowest profile id, so the pick is deterministic.
 *
 * It takes no row locks, so a writer calls it before its profile locks
 * (context/knowledge/patterns/event-row-lock-order.md).
 */

import type { Tx } from "@playa-os/db";
import { applications, profiles } from "@playa-os/db/schema";
import { and, asc, eq, isNull, sql } from "drizzle-orm";

const PENDING_STATUSES = ["invite_sent", "interview_scheduled"] as const;

/** The application whose interviewer is being chosen: its event, else its year. */
export interface InterviewerScope {
  eventId?: string | null;
  year?: number | null;
}

/** The profile id of the next interviewer in the org, or null when the org has no admin. */
export async function selectNextInterviewer(
  tx: Pick<Tx, "select">,
  orgId: string,
  scope: InterviewerScope,
): Promise<string | null> {
  const inScope = scope.eventId
    ? eq(applications.eventId, scope.eventId)
    : typeof scope.year === "number"
      ? and(eq(applications.year, scope.year), isNull(applications.eventId))
      : // No event and no year: count the admin's pending invites across the whole org. This never
        // applies to an application row (`year` is NOT NULL); it exists so a scopeless caller still
        // gets the org's least-loaded admin rather than a clock-derived year.
        undefined;

  const pending = sql<number>`count(${applications.id}) filter (where ${applications.status} in (${sql.join(
    PENDING_STATUSES.map((status) => sql`${status}`),
    sql`, `,
  )}))`;
  const lastAssigned = sql`max(${applications.reviewedAt})`;

  const [row] = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .leftJoin(
      applications,
      and(eq(applications.assignedInterviewerId, profiles.id), eq(applications.orgId, profiles.orgId), inScope),
    )
    .where(and(eq(profiles.orgId, orgId), eq(profiles.role, "admin")))
    .groupBy(profiles.id)
    .orderBy(asc(pending), sql`${lastAssigned} asc nulls first`, asc(profiles.id))
    .limit(1);
  return row?.id ?? null;
}
