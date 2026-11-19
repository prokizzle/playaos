import { annualRows } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { memberNameSearch } from "@playa-os/db/queries";
import { applications, profiles } from "@playa-os/db/schema";
import { and, eq, inArray, ne, sql } from "drizzle-orm";

import type { CampScope } from "../org/camp-scope";

/**
 * Org-scoped selectors for application administration. Interviewer workload counts the
 * applications in the caller's scope: the selected event's rows by `event_id` alone, or the
 * year's annual rows. The event branch ignores `year`, because an event's applications keep the
 * year they were stored under, which can differ from the event's start year.
 */
export async function getApplicationWorkflowOptions(
  orgId: string,
  scope: CampScope,
  input: { q?: string; excludeUserId?: string },
) {
  const { year, eventId } = scope;
  const q = input.q?.trim() ?? "";
  const [admins, workload, referrers] = await Promise.all([
    dbAdmin
      .select({ id: profiles.id, name: profiles.name })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), inArray(profiles.role, ["admin", "super_admin"])))
      .orderBy(profiles.name),
    dbAdmin
      .select({
        interviewerId: profiles.id,
        interviewerName: profiles.name,
        pendingInterviews: sql<number>`count(${applications.id}) filter (where ${applications.status} in ('invite_sent', 'interview_scheduled'))::int`,
        completedInterviews: sql<number>`count(${applications.id}) filter (where ${applications.status} = 'interviewed')::int`,
        totalAssigned: sql<number>`count(${applications.id})::int`,
        lastAssignedAt: sql<string | null>`max(${applications.reviewedAt})`,
      })
      .from(profiles)
      .leftJoin(
        applications,
        and(
          eq(applications.assignedInterviewerId, profiles.id),
          eq(applications.orgId, orgId),
          eventId === undefined ? annualRows(applications, year) : eq(applications.eventId, eventId),
        ),
      )
      .where(and(eq(profiles.orgId, orgId), inArray(profiles.role, ["admin", "super_admin"])))
      .groupBy(profiles.id, profiles.name)
      .orderBy(
        sql`count(${applications.id}) filter (where ${applications.status} in ('invite_sent', 'interview_scheduled'))`,
        sql`max(${applications.reviewedAt}) asc nulls first`,
        profiles.name,
      ),
    q.length < 2
      ? Promise.resolve([])
      : dbAdmin
          .select({ id: profiles.id, displayName: profiles.name })
          .from(profiles)
          .where(
            and(
              eq(profiles.orgId, orgId),
              inArray(profiles.role, ["member", "admin", "super_admin"]),
              memberNameSearch(profiles.name, q),
              input.excludeUserId ? ne(profiles.id, input.excludeUserId) : undefined,
            ),
          )
          .orderBy(profiles.name)
          .limit(8),
  ]);
  return {
    admins,
    workload,
    referrers: referrers.map((row) => ({ ...row, displayName: row.displayName || "Unknown" })),
  };
}
