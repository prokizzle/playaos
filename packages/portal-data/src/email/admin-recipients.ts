import { dbAdmin } from "@playa-os/db/client";
import {
  memberCampYears,
  memberTagAssignments,
  memberTags,
  profiles,
  summerCampEvents,
  summerCampRsvps,
} from "@playa-os/db/schema";
import { memberDuesStatus, userPaymentStatus } from "@playa-os/db/schema/views";
import { and, asc, eq, ilike, inArray, type SQL, sql } from "drizzle-orm";

import type { SegmentCounts } from "../contracts/segments";
import { getActiveCampYear } from "../queries/active-year";

export interface EmailRecipientFilter {
  status?: string[];
  paymentStatus?: string[];
  isAttending?: boolean;
  isBuildWeek?: boolean;
  tagIds?: string[];
  roles?: string[];
  memberIds?: string[];
}
export async function getEmailRecipients(orgId: string, filter: EmailRecipientFilter, limit?: number) {
  const conditions: SQL[] = [eq(profiles.orgId, orgId)];
  if (filter.memberIds?.length) conditions.push(inArray(profiles.id, filter.memberIds));
  else {
    if (filter.status?.length) conditions.push(inArray(profiles.status, filter.status));
    if (filter.roles?.length) conditions.push(inArray(profiles.role, filter.roles));
    if (filter.tagIds?.length)
      conditions.push(
        sql`exists(select 1 from ${memberTagAssignments} where ${memberTagAssignments.orgId} = ${orgId} and ${memberTagAssignments.userId} = ${profiles.id} and ${inArray(memberTagAssignments.tagId, filter.tagIds)})`,
      );
    if (filter.paymentStatus?.length || filter.isAttending !== undefined || filter.isBuildWeek !== undefined) {
      const year = await getActiveCampYear(orgId);
      const yearIdentity = and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
        eq(memberCampYears.userId, profiles.id),
      );
      if (filter.paymentStatus?.length)
        conditions.push(
          sql`exists(select 1 from ${userPaymentStatus} where ${userPaymentStatus.orgId} = ${orgId} and ${userPaymentStatus.userId} = ${profiles.id} and ${userPaymentStatus.year} = ${year} and ${inArray(userPaymentStatus.paymentStatus, filter.paymentStatus)})`,
        );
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
export async function getEmailComposerOptions(orgId: string, q?: string) {
  const year = await getActiveCampYear(orgId);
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
          q?.trim() ? ilike(profiles.name, `%${q.trim().replace(/[\\%_]/g, "\\$&")}%`) : undefined,
        ),
      )
      .orderBy(asc(profiles.name))
      .limit(20),
    dbAdmin
      .select({
        unpaid: sql<number>`count(*) filter(where ${memberDuesStatus.hasPaidBaseDues} = false)::int`,
        rv: sql<number>`count(*) filter(where ${memberDuesStatus.ownsRvShelter} = true and ${memberDuesStatus.hasPaidRvDues} = false)::int`,
      })
      .from(memberDuesStatus)
      .where(eq(memberDuesStatus.orgId, orgId)),
    dbAdmin
      .select({
        admins: sql<number>`count(*) filter(where ${profiles.role} = 'admin')::int`,
        active: sql<number>`count(*) filter(where ${profiles.status} = 'active')::int`,
      })
      .from(profiles)
      .where(eq(profiles.orgId, orgId)),
    dbAdmin
      .select({
        build: sql<number>`count(*) filter(where ${memberCampYears.isBuildWeek} = true)::int`,
        ticket: sql<number>`count(*) filter(where ${memberCampYears.ticketStatus} is null)::int`,
      })
      .from(memberCampYears)
      .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year))),
    dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(summerCampRsvps)
      .innerJoin(
        summerCampEvents,
        and(eq(summerCampEvents.id, summerCampRsvps.eventId), eq(summerCampEvents.orgId, orgId)),
      )
      .where(
        and(eq(summerCampRsvps.orgId, orgId), eq(summerCampEvents.year, year), eq(summerCampRsvps.status, "confirmed")),
      ),
  ]);
  const segmentCounts: SegmentCounts = {
    unpaidDues: dues[0]?.unpaid ?? 0,
    rvFeesOwed: dues[0]?.rv ?? 0,
    admins: totals[0]?.admins ?? 0,
    allMembers: totals[0]?.active ?? 0,
    attendingBuildWeek: years[0]?.build ?? 0,
    needsTicket: years[0]?.ticket ?? 0,
    attendingSummerCamp: summer[0]?.count ?? 0,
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
