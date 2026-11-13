import { and, eq, isNull, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { scholarships } from "../schema/payments";
import { excludeDraftEventRows } from "./annual-rows";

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
  /** Leave out rows of draft events, for a caller who cannot see drafts (ADR-128). */
  hideDraftEvents?: boolean;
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
  if (filters.hideDraftEvents) conditions.push(excludeDraftEventRows(scholarships, orgId));

  return dbAdmin.query.scholarships.findMany({
    where: and(...conditions),
    orderBy: [scholarships.year, scholarships.id],
    limit: filters.limit,
    offset: filters.offset,
  });
}

/** Get a single scholarship by ID, scoped to org. */
/**
 * One scholarship by id, org-scoped. With `hideDraftEvents` a draft event's row is not found, as an
 * unknown id is: drafts are admin-only (ADR-128, playa-0i3qp.11.138).
 */
export async function getScholarshipById(id: string, orgId: string, options: { hideDraftEvents?: boolean } = {}) {
  return dbAdmin.query.scholarships.findFirst({
    where: and(
      eq(scholarships.id, id),
      eq(scholarships.orgId, orgId),
      options.hideDraftEvents ? excludeDraftEventRows(scholarships, orgId) : undefined,
    ),
  });
}
