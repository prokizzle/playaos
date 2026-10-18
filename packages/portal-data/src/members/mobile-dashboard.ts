import { getDuesStatus } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  documentSignatures,
  documents,
  importantDates,
  memberCampYears,
  memberDuesStatus,
  organizations,
  profiles,
  shelterAssignments,
  shelters,
} from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, asc, eq, gte, isNotNull } from "drizzle-orm";

import { getActiveYear } from "../queries/active-year";
import { getMobileShifts } from "../shifts/member-mobile";

export class MissingMobileCampYearError extends Error {}
const amount = (value: string | null) => (value !== null && Number.isFinite(Number(value)) ? Number(value) : null);

export async function getMobileMemberDashboard(orgId: string, profileId: string, dateFrom: string) {
  const active = await getActiveYear(orgId);
  if (!active) throw new MissingMobileCampYearError("No active camp year configured");
  const year = active.year;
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
  const [annual, payment, dues, shelter, shifts, docs, dates] = await Promise.allSettled([
    dbAdmin.query.memberCampYears.findFirst({
      where: and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.userId, profileId),
        eq(memberCampYears.year, year),
      ),
      columns: { attendanceResponse: true },
    }),
    getDuesStatus(orgId, { userId: profileId, year, limit: 1 }),
    dbAdmin
      .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
      .from(memberDuesStatus)
      .where(
        and(eq(memberDuesStatus.orgId, orgId), eq(memberDuesStatus.userId, profileId), eq(memberDuesStatus.year, year)),
      )
      .limit(1),
    dbAdmin
      .select({ id: shelters.id, name: shelters.name, type: shelters.shelterType })
      .from(shelterAssignments)
      .innerJoin(shelters, and(eq(shelters.orgId, orgId), eq(shelters.id, shelterAssignments.shelterId)))
      .where(
        and(
          eq(shelterAssignments.orgId, orgId),
          eq(shelterAssignments.userId, profileId),
          eq(shelters.year, year),
          eq(shelterAssignments.status, "confirmed"),
        ),
      )
      .limit(1),
    getMobileShifts(orgId, profileId, "my-shifts", dateFrom, year),
    Promise.all([
      dbAdmin.query.documents.findMany({
        where: and(
          eq(documents.orgId, orgId),
          eq(documents.year, year),
          eq(documents.isActive, true),
          isNotNull(documents.publishedAt),
          eq(documents.requiresEsignature, true),
        ),
        columns: { id: true },
      }),
      dbAdmin.query.documentSignatures.findMany({
        where: and(
          eq(documentSignatures.orgId, orgId),
          eq(documentSignatures.userId, profileId),
          isNotNull(documentSignatures.signedAt),
        ),
        columns: { documentId: true },
      }),
    ]),
    dbAdmin.query.importantDates.findMany({
      where: and(
        eq(importantDates.orgId, orgId),
        eq(importantDates.year, year),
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
  const balance = payment.status === "fulfilled" ? payment.value[0] : undefined;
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
