import { dbAdmin } from "@playa-os/db/client";
import { duesPayments, eventParticipations, memberCampYears, payments, profiles, shelters } from "@playa-os/db/schema";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

/**
 * Export a resolved scope (ADR-132), including successful non-refunded payments only. An event
 * reads its own dues lines, shelters and participations; an annual year reads only rows with no
 * event, so a same-year event's rows never mix in.
 */
export async function getAdminMemberExport(orgId: string, scope: { eventId: string } | { year: number }) {
  const inScope = (eventColumn: AnyPgColumn, yearColumn: AnyPgColumn) =>
    "eventId" in scope ? eq(eventColumn, scope.eventId) : and(eq(yearColumn, scope.year), isNull(eventColumn));
  const members = await dbAdmin
    .select({
      id: profiles.id,
      email: profiles.email,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      status: profiles.status,
      role: profiles.role,
    })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active")))
    .orderBy(asc(profiles.email));
  if (!members.length) return [];
  const ids = members.map((member) => member.id);
  const [dues, owned, attendance] = await Promise.all([
    dbAdmin
      .select({ userId: duesPayments.userId, duesType: duesPayments.duesType })
      .from(duesPayments)
      .innerJoin(payments, and(eq(payments.id, duesPayments.paymentId), eq(payments.orgId, orgId)))
      .where(
        and(
          eq(duesPayments.orgId, orgId),
          inScope(duesPayments.eventId, duesPayments.year),
          inArray(duesPayments.userId, ids),
          eq(duesPayments.refunded, false),
          eq(payments.paymentStatus, "succeeded"),
          isNull(payments.refundedAt),
        ),
      ),
    dbAdmin
      .select({ ownerUserId: shelters.ownerUserId, shelterType: shelters.shelterType })
      .from(shelters)
      .where(
        and(eq(shelters.orgId, orgId), inScope(shelters.eventId, shelters.year), inArray(shelters.ownerUserId, ids)),
      )
      .orderBy(asc(shelters.id)),
    "eventId" in scope
      ? dbAdmin
          .select({ userId: eventParticipations.profileId, response: eventParticipations.attendanceResponse })
          .from(eventParticipations)
          .where(
            and(
              eq(eventParticipations.orgId, orgId),
              eq(eventParticipations.eventId, scope.eventId),
              inArray(eventParticipations.profileId, ids),
            ),
          )
      : dbAdmin
          .select({ userId: memberCampYears.userId, response: memberCampYears.attendanceResponse })
          .from(memberCampYears)
          .where(
            and(
              eq(memberCampYears.orgId, orgId),
              eq(memberCampYears.year, scope.year),
              inArray(memberCampYears.userId, ids),
            ),
          ),
  ]);
  return members.map(({ id, ...member }) => {
    const paid = dues.filter((row) => row.userId === id).map((row) => row.duesType);
    const ownedShelters = owned.filter((row) => row.ownerUserId === id);
    return {
      ...member,
      hasPaidBaseDues: paid.some((type) =>
        ["base_dues", "standard_dues", "supporter_dues", "patron_dues"].includes(type ?? ""),
      ),
      hasPaidRvDues: paid.some((type) => ["rv_30amp", "rv_50amp"].includes(type ?? "")),
      ownsRvShelter: ownedShelters.some((row) => ["rv", "trailer"].includes(row.shelterType)),
      shelterType: ownedShelters[0]?.shelterType ?? null,
      isAttending: attendance.some((row) => row.userId === id && row.response === "attending"),
    };
  });
}
