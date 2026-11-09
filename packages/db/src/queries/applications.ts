import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm";

import { dbAdmin, dbRls } from "../client";
import type { Tx } from "../plan-limits";
import { buildRlsToken } from "../rls";
import { applications, profiles } from "../schema/schema";

/** All application statuses allowed by the DB CHECK constraint. */
export type ApplicationStatus =
  | "draft"
  | "pending"
  | "invite_sent"
  | "interview_scheduled"
  | "interviewed"
  | "approved"
  | "waitlisted"
  | "rejected"
  | "spam";

type ApplicationFilters = {
  status?: ApplicationStatus | ApplicationStatus[];
  /** Filter to a canonical organization event. Takes precedence over the legacy year filter. */
  eventId?: string;
  year?: number;
  /**
   * Only the year-scoped rows (`event_id IS NULL`), the ADR-132 annual path. Ignored when
   * `eventId` is set. Without it a year filter also matches event rows that carry that year.
   */
  annualOnly?: boolean;
  /** Only this applicant's rows (PLA-1195). */
  userId?: string;
  virginBurner?: boolean;
  hasReferral?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
};

/**
 * Get an application by ID.
 */
export async function getApplicationById(id: string, orgId: string) {
  return dbAdmin.query.applications.findFirst({
    where: and(eq(applications.id, id), eq(applications.orgId, orgId)),
    with: {
      profile_userId: {
        columns: { id: true, name: true, email: true, phone: true, birthday: true },
      },
      profile_referredByUserId: {
        columns: { id: true, name: true },
      },
    },
  });
}

/**
 * Get an application by ID via the RLS client. The org boundary is
 * enforced by Postgres RLS, so cross-org lookups return `undefined`.
 */
export async function getApplicationByIdRls(id: string, ctx: { supabaseUserId: string; orgId: string }) {
  const token = buildRlsToken(ctx);
  return dbRls.rls(token, (tx) =>
    tx.query.applications.findFirst({
      where: eq(applications.id, id),
      with: {
        profile_userId: {
          columns: { id: true, name: true, email: true, phone: true, birthday: true },
        },
        profile_referredByUserId: {
          columns: { id: true, name: true },
        },
      },
    }),
  );
}

/**
 * Get an application by user ID.
 */
export async function getApplicationByUserId(userId: string, orgId: string, year?: number) {
  const conditions: SQL[] = [eq(applications.userId, userId), eq(applications.orgId, orgId)];

  if (year) {
    conditions.push(eq(applications.year, year));
  }

  return dbAdmin.query.applications.findFirst({
    where: and(...conditions),
  });
}

/**
 * List applications with optional filters.
 */
export async function listApplications(orgId: string, filters: ApplicationFilters = {}) {
  const conditions: SQL[] = [eq(applications.orgId, orgId)];

  if (filters.status) {
    if (Array.isArray(filters.status)) {
      conditions.push(inArray(applications.status, filters.status));
    } else {
      conditions.push(eq(applications.status, filters.status));
    }
  }
  if (filters.eventId !== undefined) {
    conditions.push(eq(applications.eventId, filters.eventId));
  } else {
    if (filters.year) conditions.push(eq(applications.year, filters.year));
    if (filters.annualOnly) conditions.push(isNull(applications.eventId));
  }
  if (filters.userId !== undefined) {
    conditions.push(eq(applications.userId, filters.userId));
  }
  if (filters.virginBurner !== undefined) {
    conditions.push(eq(applications.burningManBefore, !filters.virginBurner));
  }
  if (filters.hasReferral !== undefined) {
    if (filters.hasReferral) {
      conditions.push(isNotNull(applications.referredByUserId));
    } else {
      conditions.push(isNull(applications.referredByUserId));
    }
  }
  if (filters.search) {
    // Case-insensitive match on the applicant profile, mirroring the Waffles
    // admin list's client-side search (name or email). The applicant is the
    // `applications.user_id` FK, so scope the subquery to that profile rather
    // than joining the whole relation into the page query.
    const term = `%${filters.search}%`;
    conditions.push(
      inArray(
        applications.userId,
        dbAdmin
          .select({ id: profiles.id })
          .from(profiles)
          .where(or(ilike(profiles.name, term), ilike(profiles.email, term))),
      ),
    );
  }

  // Stable order (newest first, id tiebreak) so cursor (offset) pagination is deterministic.
  return dbAdmin.query.applications.findMany({
    where: and(...conditions),
    with: {
      profile_userId: {
        columns: { id: true, name: true, email: true, phone: true },
      },
      profile_referredByUserId: {
        columns: { id: true, name: true },
      },
    },
    orderBy: [desc(applications.createdAt), asc(applications.id)],
    limit: filters.limit,
    offset: filters.offset,
  });
}

/**
 * Update an application's status. The MCP auth layer is responsible for
 * authorization (applications:write scope). Returns the updated application.
 *
 * Throws if the application doesn't exist in this org.
 */
export async function updateApplicationStatus(
  orgId: string,
  applicationId: string,
  status: ApplicationStatus,
  executor: Pick<Tx, "update"> = dbAdmin,
): Promise<{ id: string; status: ApplicationStatus }> {
  const [row] = await executor
    .update(applications)
    .set({ status })
    .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)))
    .returning({ id: applications.id, status: applications.status });

  if (!row) throw new Error("Application not found");
  return { id: row.id, status: row.status as ApplicationStatus };
}

/**
 * Count applications by status for a given year.
 * Returns an array of applications with their status; group client-side.
 */
export async function countApplicationsByStatus(orgId: string, year?: number) {
  const conditions: SQL[] = [eq(applications.orgId, orgId)];

  if (year) {
    conditions.push(eq(applications.year, year));
  }

  return dbAdmin.query.applications.findMany({
    columns: { status: true },
    where: and(...conditions),
  });
}

/**
 * Count applications grouped by status and year for an org. Used by the MCP
 * `playaos://applications` resource to render a compact summary without
 * pulling full application rows (which include name/email joins and
 * answers JSON). The aggregation runs in Postgres.
 */
export async function countApplicationsByStatusAndYear(
  orgId: string,
): Promise<Array<{ status: string | null; year: number | null; count: number }>> {
  return dbAdmin
    .select({
      status: applications.status,
      year: applications.year,
      count: sql<number>`count(*)::int`,
    })
    .from(applications)
    .where(eq(applications.orgId, orgId))
    .groupBy(applications.status, applications.year);
}
