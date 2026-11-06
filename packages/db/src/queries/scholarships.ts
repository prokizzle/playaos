import { and, eq, isNull, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { scholarships } from "../schema/payments";

type ScholarshipFilters = {
  /** Filter by camp year. */
  year?: number;
  /** Filter by event. */
  eventId?: string;
  /** Only annual (`event_id IS NULL`) rows: the ADR-132 annual path for a year with no event. */
  annualOnly?: boolean;
  /** Filter by scholarship status. */
  status?: (typeof scholarships.$inferSelect)["status"];
  /** Filter to a single member. */
  userId?: string;
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

/** List scholarships scoped to org. */
export async function listScholarships(orgId: string, filters: ScholarshipFilters = {}) {
  const conditions: SQL[] = [eq(scholarships.orgId, orgId)];

  if (filters.year !== undefined) conditions.push(eq(scholarships.year, filters.year));
  if (filters.eventId !== undefined) conditions.push(eq(scholarships.eventId, filters.eventId));
  if (filters.annualOnly) conditions.push(isNull(scholarships.eventId));
  if (filters.status !== undefined) conditions.push(eq(scholarships.status, filters.status));
  if (filters.userId !== undefined) conditions.push(eq(scholarships.userId, filters.userId));

  return dbAdmin.query.scholarships.findMany({
    where: and(...conditions),
    orderBy: [scholarships.year, scholarships.id],
    limit: filters.limit,
    offset: filters.offset,
  });
}

/** Get a single scholarship by ID, scoped to org. */
export async function getScholarshipById(id: string, orgId: string) {
  return dbAdmin.query.scholarships.findFirst({
    where: and(eq(scholarships.id, id), eq(scholarships.orgId, orgId)),
  });
}
