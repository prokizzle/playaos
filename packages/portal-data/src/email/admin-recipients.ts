import { dbAdmin } from "@playa-os/db/client";
import { memberNameSearch } from "@playa-os/db/queries";
import {
  campParticipationDetails,
  eventParticipations,
  memberCampYears,
  memberTagAssignments,
  memberTags,
  profiles,
  summerCampEvents,
  summerCampRsvps,
} from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { eventMemberDuesStatus, eventUserPaymentStatus, memberDuesStatus } from "@playa-os/db/schema/views";
import { and, asc, eq, inArray, type SQL, sql } from "drizzle-orm";

import type { SegmentCounts } from "../contracts/segments";
import { getActiveYear } from "../settings/camp-year-lifecycle-reads";
import { EmailAdminError } from "./admin-delivery";

export interface EmailRecipientFilter {
  status?: string[];
  paymentStatus?: string[];
  isAttending?: boolean;
  isBuildWeek?: boolean;
  tagIds?: string[];
  roles?: string[];
  memberIds?: string[];
}
/**
 * Resolved audience scope (ADR-132). With `eventId`, payment, attendance and build filters and the
 * year-dependent segment counts read that event's participants; else the annual rows for `year`.
 */
export interface EmailAudienceScope {
  year: number;
  eventId?: string;
}

/** The filters that depend on a camp year or event. */
export function filterNeedsAudienceScope(filter: EmailRecipientFilter): boolean {
  if (filter.memberIds?.length) return false;
  return Boolean(filter.paymentStatus?.length) || filter.isAttending !== undefined || filter.isBuildWeek !== undefined;
}

function eventParticipation(orgId: string, eventId: string) {
  return and(
    eq(eventParticipations.orgId, orgId),
    eq(eventParticipations.eventId, eventId),
    eq(eventParticipations.profileId, profiles.id),
    inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
  );
}

/**
 * An event audience is always bounded by the event's visible participants (ADR-132), so an event
 * broadcast with no filter, or with only roles, tags or member IDs, never reaches the whole camp, and
 * declined or cancelled participants never match a payment or attendance filter.
 */
function eventAudienceConditions(orgId: string, eventId: string, filter: EmailRecipientFilter): SQL[] {
  const participation = eventParticipation(orgId, eventId);
  const conditions: SQL[] = [sql`exists(select 1 from ${eventParticipations} where ${participation})`];
  if (filter.memberIds?.length) return conditions;
  if (filter.paymentStatus?.length)
    conditions.push(
      sql`exists(select 1 from ${eventUserPaymentStatus} where ${eventUserPaymentStatus.orgId} = ${orgId} and ${eventUserPaymentStatus.eventId} = ${eventId} and ${eventUserPaymentStatus.userId} = ${profiles.id} and ${inArray(eventUserPaymentStatus.paymentStatus, filter.paymentStatus as ("paid" | "partial" | "unpaid")[])})`,
    );
  if (filter.isBuildWeek !== undefined)
    conditions.push(
      sql`exists(select 1 from ${eventParticipations} inner join ${campParticipationDetails} on ${campParticipationDetails.orgId} = ${eventParticipations.orgId} and ${campParticipationDetails.eventId} = ${eventParticipations.eventId} and ${campParticipationDetails.participationId} = ${eventParticipations.id} where ${participation} and ${campParticipationDetails.isBuildCrew} = ${filter.isBuildWeek})`,
    );
  if (filter.isAttending !== undefined) {
    const attending = sql`exists(select 1 from ${eventParticipations} where ${participation} and ${eventParticipations.attendanceResponse} = 'attending')`;
    conditions.push(filter.isAttending ? attending : sql`not (${attending})`);
  }
  return conditions;
}

/**
 * Camp members matching `filter`. Payment, attendance and build-week filters read `scope` (ADR-132);
 * without one, the active camp year. A scope with `eventId` always limits the audience to that
 * event's participants, member IDs included.
 */
export async function getEmailRecipients(
  orgId: string,
  filter: EmailRecipientFilter,
  limit: number | undefined,
  scope: EmailAudienceScope | null,
) {
  const conditions: SQL[] = [eq(profiles.orgId, orgId)];
  if (filter.memberIds?.length) {
    conditions.push(inArray(profiles.id, filter.memberIds));
    if (scope?.eventId) conditions.push(...eventAudienceConditions(orgId, scope.eventId, filter));
  } else {
    if (filter.status?.length) conditions.push(inArray(profiles.status, filter.status));
    if (filter.roles?.length) conditions.push(inArray(profiles.role, filter.roles));
    if (filter.tagIds?.length)
      conditions.push(
        sql`exists(select 1 from ${memberTagAssignments} where ${memberTagAssignments.orgId} = ${orgId} and ${memberTagAssignments.userId} = ${profiles.id} and ${inArray(memberTagAssignments.tagId, filter.tagIds)})`,
      );
    if (scope?.eventId) {
      conditions.push(...eventAudienceConditions(orgId, scope.eventId, filter));
    } else if (filterNeedsAudienceScope(filter)) {
      // A camp-wide (null) scope cannot answer a year-dependent filter; never guess the active year.
      if (!scope) throw new EmailAdminError("validation", "Choose an event or camp year for this filter");
      const { year } = scope;
      const yearIdentity = and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
        eq(memberCampYears.userId, profiles.id),
      );
      // Evaluated for the resolved year: `user_payment_status` only covers the active camp year.
      if (filter.paymentStatus?.length)
        conditions.push(inArray(sql`public.get_payment_status(${profiles.id}, ${year}::int)`, filter.paymentStatus));
      if (filter.isBuildWeek !== undefined)
        conditions.push(
          sql`exists(select 1 from ${memberCampYears} where ${yearIdentity} and ${memberCampYears.isBuildWeek} = ${filter.isBuildWeek})`,
        );
      if (filter.isAttending !== undefined) {
        const attending = sql`exists(select 1 from ${memberCampYears} where ${yearIdentity} and ${memberCampYears.attendanceResponse} = 'attending')`;
        conditions.push(filter.isAttending ? attending : sql`not (${attending})`);
      }
    }
  }
  if (limit !== undefined) conditions.push(sql`nullif(btrim(${profiles.email}::text, E' \t\r\n'), '') IS NOT NULL`);
  const query = dbAdmin
    .select({ id: profiles.id, name: profiles.name, email: profiles.email })
    .from(profiles)
    .where(and(...conditions))
    .orderBy(asc(profiles.name));
  const recipients = await (limit === undefined ? query : query.limit(limit));
  return recipients.filter((row): row is typeof row & { email: string } => Boolean(row.email?.trim()));
}
/**
 * Composer tags, member search and segment counts. Year-dependent counts read `scope` (ADR-132):
 * an event reads its participants' dues and camp details; `null` means no camp year is configured,
 * so those counts are unknown. Annual dues counts exist only for the active camp year. The caller resolves the scope (playa-0i3qp.11.5.8). Summer camp stays keyed by
 * year: it is a camp activity of its own, not part of an event.
 */
export async function getEmailComposerOptions(orgId: string, q: string | undefined, scope: EmailAudienceScope | null) {
  const year = scope?.year ?? null;
  const eventId = scope?.eventId;
  // `member_dues_status` only covers the active camp year, so another annual year's dues are unknown.
  const duesKnown = year !== null && (eventId !== undefined || (await getActiveYear(orgId))?.year === year);
  const [tags, members, dues, totals, years, summer] = await Promise.all([
    dbAdmin
      .select({
        id: memberTags.id,
        name: memberTags.name,
        color: memberTags.color,
        memberCount: sql<number>`count(${memberTagAssignments.id})::int`,
      })
      .from(memberTags)
      .leftJoin(
        memberTagAssignments,
        and(eq(memberTagAssignments.tagId, memberTags.id), eq(memberTagAssignments.orgId, orgId)),
      )
      .where(eq(memberTags.orgId, orgId))
      .groupBy(memberTags.id)
      .orderBy(asc(memberTags.name)),
    dbAdmin
      .select({ id: profiles.id, name: profiles.name, email: profiles.email })
      .from(profiles)
      .where(
        and(
          eq(profiles.orgId, orgId),
          eq(profiles.status, "active"),
          q?.trim() ? memberNameSearch(profiles.name, q.trim()) : undefined,
        ),
      )
      .orderBy(asc(profiles.name))
      .limit(20),
    duesKnown ? duesCounts(orgId, eventId) : null,
    dbAdmin
      .select({
        admins: sql<number>`count(*) filter(where ${profiles.role} = 'admin')::int`,
        active: sql<number>`count(*) filter(where ${profiles.status} = 'active')::int`,
      })
      .from(profiles)
      .where(eq(profiles.orgId, orgId)),
    year === null ? null : campDetailCounts(orgId, year, eventId),
    year === null
      ? null
      : dbAdmin
          .select({ count: sql<number>`count(*)::int` })
          .from(summerCampRsvps)
          .innerJoin(
            summerCampEvents,
            and(eq(summerCampEvents.id, summerCampRsvps.eventId), eq(summerCampEvents.orgId, orgId)),
          )
          .where(
            and(
              eq(summerCampRsvps.orgId, orgId),
              eq(summerCampEvents.year, year),
              eq(summerCampRsvps.status, "confirmed"),
            ),
          ),
  ]);
  const segmentCounts: SegmentCounts = {
    unpaidDues: dues ? (dues[0]?.unpaid ?? 0) : null,
    rvFeesOwed: dues ? (dues[0]?.rv ?? 0) : null,
    admins: totals[0]?.admins ?? 0,
    allMembers: totals[0]?.active ?? 0,
    attendingBuildWeek: years ? (years[0]?.build ?? 0) : null,
    needsTicket: years ? (years[0]?.ticket ?? 0) : null,
    attendingSummerCamp: summer ? (summer[0]?.count ?? 0) : null,
    hasntLoggedIn: null,
    outstandingRsvp: null,
    hasUnsignedDocuments: null,
  };
  return {
    tags: tags.map((tag) => ({ ...tag, color: tag.color ?? "#6b7280" })),
    members: members.filter((row): row is typeof row & { email: string } => Boolean(row.email?.trim())),
    segmentCounts,
  };
}

function duesCounts(orgId: string, eventId: string | undefined) {
  if (eventId)
    return dbAdmin
      .select({
        unpaid: sql<number>`count(*) filter(where ${eventMemberDuesStatus.hasPaidBaseDues} = false)::int`,
        rv: sql<number>`count(*) filter(where ${eventMemberDuesStatus.ownsRvShelter} = true and ${eventMemberDuesStatus.hasPaidRvDues} = false)::int`,
      })
      .from(eventMemberDuesStatus)
      .where(
        and(
          eq(eventMemberDuesStatus.orgId, orgId),
          eq(eventMemberDuesStatus.eventId, eventId),
          inArray(eventMemberDuesStatus.participationStatus, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
        ),
      );
  return dbAdmin
    .select({
      unpaid: sql<number>`count(*) filter(where ${memberDuesStatus.hasPaidBaseDues} = false)::int`,
      rv: sql<number>`count(*) filter(where ${memberDuesStatus.ownsRvShelter} = true and ${memberDuesStatus.hasPaidRvDues} = false)::int`,
    })
    .from(memberDuesStatus)
    .where(eq(memberDuesStatus.orgId, orgId));
}

function campDetailCounts(orgId: string, year: number, eventId: string | undefined) {
  if (eventId)
    return dbAdmin
      .select({
        build: sql<number>`count(*) filter(where ${campParticipationDetails.isBuildCrew} = true)::int`,
        ticket: sql<number>`count(*) filter(where ${campParticipationDetails.ticketStatus} is null)::int`,
      })
      .from(eventParticipations)
      .leftJoin(
        campParticipationDetails,
        and(
          eq(campParticipationDetails.orgId, eventParticipations.orgId),
          eq(campParticipationDetails.eventId, eventParticipations.eventId),
          eq(campParticipationDetails.participationId, eventParticipations.id),
        ),
      )
      .where(
        and(
          eq(eventParticipations.orgId, orgId),
          eq(eventParticipations.eventId, eventId),
          inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
        ),
      );
  return dbAdmin
    .select({
      build: sql<number>`count(*) filter(where ${memberCampYears.isBuildWeek} = true)::int`,
      ticket: sql<number>`count(*) filter(where ${memberCampYears.ticketStatus} is null)::int`,
    })
    .from(memberCampYears)
    .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year)));
}
