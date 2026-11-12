import { annualRows } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  documentSignatures,
  documents,
  eventParticipations,
  importantDates,
  memberCampYears,
  organizations,
  profiles,
  shelterAssignments,
  shelters,
} from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { eventMemberDuesStatus, memberDuesStatus } from "@playa-os/db/schema/views";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, asc, eq, gte, inArray, isNotNull } from "drizzle-orm";

import { importantDatesScopeCondition } from "../dates/important-dates-scope";
import { memberOwnsSignature } from "../documents/event-signature";
import { memberRequiredDocumentScope } from "../documents/member-document-scope";
import type { ResolvedReadScope } from "../org/resolved-read-scope";
import { getMemberDuesBalance } from "../payments/dues-scope";
import type { PaymentReadScope } from "../payments/read-scope";
import { getMobileShifts } from "../shifts/member-mobile";

const amount = (value: string | null) => (value !== null && Number.isFinite(Number(value)) ? Number(value) : null);

/**
 * Base-dues flag from the same ledger as the balance, so an event year never reads the annual view.
 * The event view has rows only for participants. A member outside the event owes it nothing, so
 * the missing row reads as unpaid, not as a failed payment section.
 */
async function readBaseDuesPaid(orgId: string, profileId: string, scope: PaymentReadScope) {
  if (scope.eventId) {
    const v = eventMemberDuesStatus;
    const rows = await dbAdmin
      .select({ hasPaidBaseDues: v.hasPaidBaseDues })
      .from(v)
      .where(and(eq(v.orgId, orgId), eq(v.eventId, scope.eventId), eq(v.userId, profileId)))
      .limit(1);
    return rows.length > 0 ? rows : [{ hasPaidBaseDues: false }];
  }
  const v = memberDuesStatus;
  return dbAdmin
    .select({ hasPaidBaseDues: v.hasPaidBaseDues })
    .from(v)
    .where(and(eq(v.orgId, orgId), eq(v.userId, profileId), eq(v.year, scope.year)))
    .limit(1);
}

/** The member's attendance answer in the scope: the event participation, or the annual camp year. */
async function readAttendance(orgId: string, profileId: string, scope: ResolvedReadScope) {
  if (scope.kind === "event") {
    const [row] = await dbAdmin
      .select({ attendanceResponse: eventParticipations.attendanceResponse })
      .from(eventParticipations)
      .where(
        and(
          eq(eventParticipations.orgId, orgId),
          eq(eventParticipations.eventId, scope.eventId),
          eq(eventParticipations.profileId, profileId),
          // Declined and cancelled rows keep their answers; they count as no participation.
          inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
        ),
      )
      .limit(1);
    return row;
  }
  return dbAdmin.query.memberCampYears.findFirst({
    where: and(
      eq(memberCampYears.orgId, orgId),
      eq(memberCampYears.userId, profileId),
      eq(memberCampYears.year, scope.year),
    ),
    columns: { attendanceResponse: true },
  });
}

/**
 * The mobile home screen for the request's resolved scope (ADR-132). The caller resolves the scope
 * (an explicit event, an unambiguous year, or the configured camp year), so nothing here reads the
 * active year or the clock. An event reads that event's ledger, participation, shelter, shifts,
 * documents, signatures and dates; the annual path reads the year's rows.
 */
export async function getMobileMemberDashboard(
  orgId: string,
  profileId: string,
  dateFrom: string,
  scope: ResolvedReadScope,
) {
  const year = scope.year;
  const eventId = scope.kind === "event" ? scope.eventId : undefined;
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)),
    columns: {
      id: true,
      name: true,
      email: true,
      role: true,
      status: true,
      playaName: true,
      homeCity: true,
      profilePhotoPath: true,
      referralCode: true,
    },
  });
  if (!profile) throw new Error("Member profile not found");
  const org = profile.referralCode
    ? await dbAdmin.query.organizations.findFirst({
        where: eq(organizations.id, orgId),
        columns: { slug: true },
      })
    : undefined;
  // The scope names its ledger (playa-0i3qp.29): an event reads that event's balance and base-dues
  // flag, the annual path the year's.
  const payScope: PaymentReadScope = eventId ? { year, eventId } : { year };
  const [annual, payment, dues, shelter, shifts, docs, dates] = await Promise.allSettled([
    readAttendance(orgId, profileId, scope),
    getMemberDuesBalance(orgId, profileId, payScope),
    readBaseDuesPaid(orgId, profileId, payScope),
    dbAdmin
      .select({ id: shelters.id, name: shelters.name, type: shelters.shelterType })
      .from(shelterAssignments)
      .innerJoin(shelters, and(eq(shelters.orgId, orgId), eq(shelters.id, shelterAssignments.shelterId)))
      .where(
        and(
          eq(shelterAssignments.orgId, orgId),
          eq(shelterAssignments.userId, profileId),
          eventId
            ? and(eq(shelters.eventId, eventId), eq(shelterAssignments.eventId, eventId))
            : annualRows(shelters, year),
          eq(shelterAssignments.status, "confirmed"),
        ),
      )
      .limit(1),
    getMobileShifts(orgId, profileId, "my-shifts", dateFrom, eventId ? { year, eventId } : { year }),
    Promise.all([
      dbAdmin.query.documents.findMany({
        where: and(
          eq(documents.orgId, orgId),
          // The portal's gate rule: the event's own documents, plus its year's reusable (event-less)
          // ones for a member with an application to the event.
          memberRequiredDocumentScope(orgId, profileId, scope),
          eq(documents.isActive, true),
          isNotNull(documents.publishedAt),
          eq(documents.requiresEsignature, true),
        ),
        columns: { id: true },
      }),
      dbAdmin.query.documentSignatures.findMany({
        where: and(
          eq(documentSignatures.orgId, orgId),
          // The member's own signature, or an anonymous embed one on their application (playa-0i3qp.11.49).
          memberOwnsSignature(orgId, profileId),
          isNotNull(documentSignatures.signedAt),
          // On an event only a signature made for it counts, as the portal gate reads it.
          eventId ? eq(documentSignatures.eventId, eventId) : undefined,
        ),
        columns: { documentId: true },
      }),
    ]),
    dbAdmin.query.importantDates.findMany({
      where: and(
        eq(importantDates.orgId, orgId),
        importantDatesScopeCondition(orgId, scope),
        eq(importantDates.isVisible, true),
        gte(importantDates.date, dateFrom),
      ),
      columns: { id: true, title: true, date: true, description: true, category: true },
      orderBy: [asc(importantDates.date), asc(importantDates.id)],
      limit: 5,
    }),
  ]);
  const failedSections = new Set<string>();
  for (const [section, result] of [
    ["profile", annual],
    ["payment", payment],
    ["payment", dues],
    ["shelter", shelter],
    ["shifts", shifts],
    ["documents", docs],
    ["dates", dates],
  ] as const) {
    if (result.status === "rejected") {
      failedSections.add(section);
      logError(result.reason, { action: `mobile-dashboard/${section}`, userId: profileId, extra: { orgId } });
    }
  }
  const balance = payment.status === "fulfilled" ? payment.value : undefined;
  const base = dues.status === "fulfilled" ? dues.value[0] : undefined;
  if (!base || base.hasPaidBaseDues === null) failedSections.add("payment");
  const remaining = balance ? amount(balance.balance) : null;
  const signed = docs.status === "fulfilled" ? new Set(docs.value[1].map((row) => row.documentId)) : new Set<string>();
  return {
    year,
    failedSections: [...failedSections],
    profile: {
      id: profile.id,
      name: profile.name,
      email: profile.email,
      role: profile.role,
      status: profile.status,
      playaName: profile.playaName,
      homeCity: profile.homeCity,
      profilePhotoUrl: profile.profilePhotoPath,
      isAttendingThisYear: annual.status === "fulfilled" && annual.value?.attendanceResponse === "attending",
    },
    hasPaidBaseDues: base?.hasPaidBaseDues === true,
    payment: balance
      ? {
          status: balance.paymentStatus,
          amountOwed: amount(balance.amountOwed),
          amountPaid: amount(balance.amountPaid),
          remaining: remaining === null ? null : Math.max(0, remaining),
        }
      : null,
    shelter: shelter.status === "fulfilled" ? (shelter.value[0] ?? null) : null,
    upcomingShifts:
      shifts.status === "fulfilled"
        ? shifts.value.shifts.slice(0, 5).map((row) => ({
            id: row.signupId ?? row.id,
            date: row.date,
            startTime: row.startTime ?? "",
            endTime: row.endTime ?? "",
            type: row.type.name,
          }))
        : [],
    unsignedDocumentsCount: docs.status === "fulfilled" ? docs.value[0].filter((row) => !signed.has(row.id)).length : 0,
    importantDates: dates.status === "fulfilled" ? dates.value : [],
    referralLink:
      org && profile.referralCode
        ? `${orgOrigin(org.slug)}/apply?ref=${encodeURIComponent(profile.referralCode)}`
        : null,
  };
}
