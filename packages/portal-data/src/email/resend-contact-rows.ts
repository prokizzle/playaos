import { listAnnualMemberDuesStatus } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { campParticipationDetails, eventParticipations, memberCampYears, profiles } from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { eventMemberDuesStatus } from "@playa-os/db/schema/views";
import { and, asc, eq, inArray } from "drizzle-orm";

/** The event a contact sync reads, with the slug that names its Resend properties. */
export interface ContactSyncEvent {
  id: string;
  slug: string;
  name: string;
  /**
   * The suffix the event's properties were set up with. Set from the stored setup value, so a
   * later slug rename does not move sync onto keys setup never created; computed from the slug
   * only when absent.
   */
  propertySuffix?: string;
}

/**
 * The resolved scope of one contact sync (ADR-132): an event reads its own participants, a year
 * with no event reads that year's members. The caller resolves it; the sync never reads a clock.
 */
export interface ContactSyncScope {
  year: number;
  event?: ContactSyncEvent;
}

export interface SyncRow {
  id: string;
  email: string;
  name: string | null;
  role: string | null;
  status: string | null;
  /** The member is in the scope's audience: an event's visible participant, or any member for a year. */
  inScope: boolean;
  hasPaidBaseDues: boolean;
  hasPaidRvDues: boolean;
  ownsRvShelter: boolean;
  attendanceResponse: string | null;
  isBuildWeek: boolean | null;
  ticketStatus: string | null;
  /** The member has a record in the scope: a member_camp_years row for the year, or a visible participation for the event. */
  hasScopeRecord: boolean;
}

const SYNCED_MEMBER_STATUSES = ["active", "approved"];

interface RawRow {
  id: string;
  email: string | null;
  name: string | null;
  role: string | null;
  status: string | null;
  inScope: boolean;
  hasPaidBaseDues: boolean | null;
  hasPaidRvDues: boolean | null;
  ownsRvShelter: boolean | null;
  attendanceResponse: string | null;
  isBuildWeek: boolean | null;
  ticketStatus: string | null;
  hasScopeRecord: boolean;
}

function toSyncRows(rows: RawRow[]): SyncRow[] {
  return rows
    .filter((row) => Boolean(row.email?.trim()))
    .map((row) => ({
      ...row,
      email: (row.email as string).trim().toLowerCase(),
      hasPaidBaseDues: row.hasPaidBaseDues === true,
      hasPaidRvDues: row.hasPaidRvDues === true,
      ownsRvShelter: row.ownsRvShelter === true,
    }));
}

/**
 * The annual read: member_camp_years for the scope's year and that year's annual dues lines. The
 * member_dues_status view pins the org's latest active year, so joining it gave a past year the
 * latest year's flags; listAnnualMemberDuesStatus reads the scope's year (playa-0i3qp.11.123).
 */
async function loadAnnualRows(orgId: string, year: number): Promise<SyncRow[]> {
  const [rows, duesRows] = await Promise.all([
    dbAdmin
      .select({
        id: profiles.id,
        email: profiles.email,
        name: profiles.name,
        role: profiles.role,
        status: profiles.status,
        campYearId: memberCampYears.id,
        attendanceResponse: memberCampYears.attendanceResponse,
        isBuildWeek: memberCampYears.isBuildWeek,
        ticketStatus: memberCampYears.ticketStatus,
      })
      .from(profiles)
      .leftJoin(
        memberCampYears,
        and(eq(memberCampYears.userId, profiles.id), eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year)),
      )
      .where(and(eq(profiles.orgId, orgId), inArray(profiles.status, SYNCED_MEMBER_STATUSES)))
      .orderBy(asc(profiles.id)),
    listAnnualMemberDuesStatus(orgId, year),
  ]);
  const duesByMember = new Map(duesRows.map((dues) => [dues.userId, dues]));
  return toSyncRows(
    rows.map(({ campYearId, ...row }) => {
      const dues = duesByMember.get(row.id);
      return {
        ...row,
        hasPaidBaseDues: dues?.hasPaidBaseDues ?? null,
        hasPaidRvDues: dues?.hasPaidRvDues ?? null,
        ownsRvShelter: dues?.ownsRvShelter ?? null,
        inScope: true,
        hasScopeRecord: campYearId !== null,
      };
    }),
  );
}

/**
 * The event read: the member's visible participation in the event, its camp details and the
 * event-keyed dues view, the same sources as the event segment counts in `getEmailComposerOptions`.
 */
async function loadEventRows(orgId: string, eventId: string): Promise<SyncRow[]> {
  const rows = await dbAdmin
    .select({
      id: profiles.id,
      email: profiles.email,
      name: profiles.name,
      role: profiles.role,
      status: profiles.status,
      participationId: eventParticipations.id,
      hasPaidBaseDues: eventMemberDuesStatus.hasPaidBaseDues,
      hasPaidRvDues: eventMemberDuesStatus.hasPaidRvDues,
      ownsRvShelter: eventMemberDuesStatus.ownsRvShelter,
      attendanceResponse: eventParticipations.attendanceResponse,
      isBuildWeek: campParticipationDetails.isBuildCrew,
      ticketStatus: campParticipationDetails.ticketStatus,
    })
    .from(profiles)
    .leftJoin(
      eventParticipations,
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.profileId, profiles.id),
        inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
      ),
    )
    .leftJoin(
      campParticipationDetails,
      and(
        eq(campParticipationDetails.orgId, eventParticipations.orgId),
        eq(campParticipationDetails.eventId, eventParticipations.eventId),
        eq(campParticipationDetails.participationId, eventParticipations.id),
      ),
    )
    .leftJoin(
      eventMemberDuesStatus,
      and(
        eq(eventMemberDuesStatus.orgId, orgId),
        eq(eventMemberDuesStatus.eventId, eventId),
        eq(eventMemberDuesStatus.userId, eventParticipations.profileId),
      ),
    )
    .where(and(eq(profiles.orgId, orgId), inArray(profiles.status, SYNCED_MEMBER_STATUSES)))
    .orderBy(asc(profiles.id));
  return toSyncRows(
    rows.map(({ participationId, ...row }) => ({
      ...row,
      inScope: participationId !== null,
      hasScopeRecord: participationId !== null,
    })),
  );
}

/** Every active or approved member of the camp, in profile-id order, read for the scope. */
export function loadSyncRows(orgId: string, scope: ContactSyncScope): Promise<SyncRow[]> {
  return scope.event ? loadEventRows(orgId, scope.event.id) : loadAnnualRows(orgId, scope.year);
}
