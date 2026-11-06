import "server-only";

import { getEventTicketGaps, listEventTicketRows } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { and, eq, isNull, or, type SQL, sql } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

import { TICKET_STATUSES, type TicketStatus } from "./ticket-statuses";

export interface TicketMemberRow {
  id: string;
  name: string;
  email: string;
  ticket_status: TicketStatus | null;
  ticket_confirmation_number: string | null;
  /** Event rows only: the participation's status and attendance, so the gap banner's rule is visible. */
  participation?: { status: string; attendance: string | null };
}

export interface TicketRows {
  members: TicketMemberRow[];
  gapCount: number;
}

type StatusFilter = TicketStatus | null | undefined;

/** `all`/absent -> no filter; `not_set` -> rows with no status; a known status -> that status. */
function statusFilter(raw: string | undefined): StatusFilter {
  if (!raw || raw === "all") return undefined;
  if (raw === "not_set") return null;
  return (TICKET_STATUSES as readonly string[]).includes(raw) ? (raw as TicketStatus) : undefined;
}

function matchesSearch(row: { name: string; email: string }, search: string | undefined) {
  if (!search) return true;
  const needle = search.toLowerCase();
  return row.name.toLowerCase().includes(needle) || row.email.toLowerCase().includes(needle);
}

const byName = (a: TicketMemberRow, b: TicketMemberRow) => a.name.localeCompare(b.name);

/**
 * One event's participations (ADR-132). The gap count is the canonical event_ticket_gaps
 * projection: confirmed participants not answering not_attending who still need a ticket. The
 * table lists every participation, so pending or not-attending rows can need a ticket without
 * counting toward the gap.
 */
async function loadEventRows(
  orgId: string,
  eventId: string,
  filters: { status?: string; search?: string },
): Promise<TicketRows> {
  const [rows, gaps] = await Promise.all([
    listEventTicketRows(orgId, eventId, { ticketStatus: statusFilter(filters.status) }),
    getEventTicketGaps(orgId, eventId),
  ]);
  const members = rows
    .map((row) => ({
      id: row.userId,
      name: row.name ?? "",
      email: row.email ?? "",
      ticket_status: row.ticketStatus,
      ticket_confirmation_number: row.ticketConfirmationNumber,
      participation: { status: row.participationStatus, attendance: row.attendanceResponse },
    }))
    .filter((row) => matchesSearch(row, filters.search))
    .sort(byName);
  return { members, gapCount: gaps.length };
}

/** The year's annual rows (member_camp_years), for an org with no event in that year. */
async function loadAnnualRows(
  orgId: string,
  year: number,
  filters: { status?: string; search?: string },
): Promise<TicketRows> {
  const conditions: SQL[] = [eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)];
  const status = statusFilter(filters.status);
  if (status === null) conditions.push(isNull(memberCampYears.ticketStatus));
  else if (status !== undefined) conditions.push(eq(memberCampYears.ticketStatus, status));

  // Join profiles scoped by orgId so a profile must also belong to this org.
  const orgProfile = and(eq(memberCampYears.userId, profiles.id), eq(profiles.orgId, orgId));
  const [rows, gapCountResult] = await Promise.all([
    dbAdmin
      .select({
        ticketStatus: memberCampYears.ticketStatus,
        ticketConfirmationNumber: memberCampYears.ticketConfirmationNumber,
        profileId: profiles.id,
        profileName: profiles.name,
        profileEmail: profiles.email,
      })
      .from(memberCampYears)
      .innerJoin(profiles, orgProfile)
      .where(and(...conditions)),
    dbAdmin
      .select({ count: sql<number>`count(*)` })
      .from(memberCampYears)
      .innerJoin(profiles, orgProfile)
      .where(
        and(
          eq(memberCampYears.year, year),
          eq(memberCampYears.orgId, orgId),
          or(eq(memberCampYears.ticketStatus, "need_ticket"), isNull(memberCampYears.ticketStatus)),
        ),
      ),
  ]);
  const members = rows
    .map((row) => ({
      id: row.profileId,
      name: row.profileName ?? "",
      email: row.profileEmail ?? "",
      ticket_status: row.ticketStatus,
      ticket_confirmation_number: row.ticketConfirmationNumber,
    }))
    .filter((row) => matchesSearch(row, filters.search))
    .sort(byName);
  return { members, gapCount: Number(gapCountResult[0]?.count ?? 0) };
}

/** Ticket rows for the scope the page rendered. */
export function loadTicketRows(
  orgId: string,
  scope: RenderableEventScope,
  filters: { status?: string; search?: string },
): Promise<TicketRows> {
  return scope.kind === "event"
    ? loadEventRows(orgId, scope.event.id, filters)
    : loadAnnualRows(orgId, scope.year, filters);
}
