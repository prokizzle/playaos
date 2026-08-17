import { and, eq, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { memberCampYears } from "../schema/camp-years";

type TicketFilters = {
  /** Filter by camp year. */
  year?: number;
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
export async function listTickets(orgId: string, filters: TicketFilters = {}) {
  const conditions: SQL[] = [eq(memberCampYears.orgId, orgId)];

  if (filters.year !== undefined) conditions.push(eq(memberCampYears.year, filters.year));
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
