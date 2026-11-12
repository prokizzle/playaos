import { and, eq, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { memberCampYears } from "../schema/camp-years";
import { profiles } from "../schema/profiles";

type TicketFilters = {
  /**
   * The camp year (required): `member_camp_years` has no event_id, so the year is the row's whole
   * scope, and callers resolve the request scope first (an event reads its participations instead).
   */
  year: number;
  /** Filter by ticket status. */
  ticketStatus?: NonNullable<(typeof memberCampYears.$inferSelect)["ticketStatus"]>;
  /** Filter to a single member. */
  userId?: string;
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

/** List member ticket rows (member_camp_years ticket fields), scoped to org. */
export async function listTickets(orgId: string, filters: TicketFilters) {
  const conditions: SQL[] = [eq(memberCampYears.orgId, orgId)];

  conditions.push(eq(memberCampYears.year, filters.year));
  if (filters.ticketStatus !== undefined) conditions.push(eq(memberCampYears.ticketStatus, filters.ticketStatus));
  if (filters.userId !== undefined) conditions.push(eq(memberCampYears.userId, filters.userId));

  return dbAdmin.query.memberCampYears.findMany({
    where: and(...conditions),
    columns: {
      id: true,
      orgId: true,
      userId: true,
      year: true,
      ticketStatus: true,
      ticketConfirmationNumber: true,
      ticketNotes: true,
      hasWillCallTicket: true,
    },
    orderBy: [memberCampYears.year, memberCampYears.userId],
    limit: filters.limit,
    offset: filters.offset,
  });
}

/** Admin ticket-page projection, with member identity and vehicle-pass fields. */
export async function listAdminTicketRows(orgId: string, filters: Pick<TicketFilters, "year" | "limit" | "offset">) {
  const conditions: SQL[] = [eq(memberCampYears.orgId, orgId)];
  conditions.push(eq(memberCampYears.year, filters.year));

  const query = dbAdmin
    .select({
      id: memberCampYears.id,
      orgId: memberCampYears.orgId,
      userId: memberCampYears.userId,
      year: memberCampYears.year,
      ticketStatus: memberCampYears.ticketStatus,
      ticketConfirmationNumber: memberCampYears.ticketConfirmationNumber,
      ticketNotes: memberCampYears.ticketNotes,
      hasWillCallTicket: memberCampYears.hasWillCallTicket,
      vehiclePassStatus: memberCampYears.vehiclePassStatus,
      vehiclePassConfirmation: memberCampYears.vehiclePassConfirmation,
      profile: { name: profiles.name, email: profiles.email },
    })
    .from(memberCampYears)
    .leftJoin(profiles, and(eq(memberCampYears.userId, profiles.id), eq(profiles.orgId, orgId)))
    .where(and(...conditions))
    .orderBy(memberCampYears.year, memberCampYears.userId);

  if (filters.limit !== undefined && filters.offset !== undefined) {
    return query.limit(filters.limit).offset(filters.offset);
  }
  if (filters.limit !== undefined) return query.limit(filters.limit);
  if (filters.offset !== undefined) return query.offset(filters.offset);
  return query;
}

/** Get a single ticket row by member_camp_years id, scoped to org. */
export async function getTicketById(id: string, orgId: string) {
  return dbAdmin.query.memberCampYears.findFirst({
    where: and(eq(memberCampYears.id, id), eq(memberCampYears.orgId, orgId)),
    columns: {
      id: true,
      orgId: true,
      userId: true,
      year: true,
      ticketStatus: true,
      ticketConfirmationNumber: true,
      ticketNotes: true,
      hasWillCallTicket: true,
    },
  });
}
