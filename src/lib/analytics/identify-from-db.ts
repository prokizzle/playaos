import { logError } from "@playa-os/portal-infra/errors/logger";
import { isQueueEnabled } from "@playa-os/portal-infra/queue/config";
import { enqueue } from "@playa-os/portal-infra/queue/producer";
import type { AnalyticsPayload } from "@playa-os/portal-infra/queue/types";
import { and, asc, eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import {
  documentSignatures,
  documents,
  memberCampYears,
  memberDuesStatus,
  profiles,
  shelters,
} from "@/lib/drizzle/schema/schema";

import { identify } from "./server";

/**
 * Fetch a user's full profile, dues status, and shelter from the DB,
 * then call identify() which fans out to all analytics destinations.
 *
 * Fire-and-forget (void return). Use identifyFromDbAsync() if you need to await.
 */
export function identifyFromDb(userId: string) {
  // Queue path: enqueue identify for async processing
  if (isQueueEnabled("analytics")) {
    const payload: AnalyticsPayload = {
      type: "analytics",
      action: "identify",
      userId,
      retryCount: 0,
    };
    enqueue("analytics", payload).catch((e) => {
      logError(e, { action: "identifyFromDb.enqueue", extra: { userId } });
    });
    return;
  }

  identifyFromDbAsync(userId).catch((e) => {
    logError(e, { action: "identifyFromDb", extra: { userId } });
  });
}

/**
 * Awaitable version — used by bulk sync (syncAllContacts).
 */
export async function identifyFromDbAsync(userId: string): Promise<void> {
  const currentYear = new Date().getFullYear();

  const profile = await db.query.profiles.findFirst({
    where: eq(profiles.id, userId),
    columns: {
      email: true,
      firstName: true,
      lastName: true,
      name: true,
      status: true,
      role: true,
      homeCity: true,
      playaName: true,
      phone: true,
      createdAt: true,
      yearJoined: true,
      emailMarketingOptIn: true,
      selectedDuesTier: true,
      referralCode: true,
    },
  });

  if (!profile) {
    logError(new Error(`identifyFromDb: profile not found for ${userId}`), {
      action: "identifyFromDb",
    });
    return;
  }

  // Run independent queries in parallel for lower latency
  const [campYear, yearsRows, duesRows, shelterRows, requiredDocsRows, signedDocsRows] = await Promise.all([
    db.query.memberCampYears.findFirst({
      where: and(eq(memberCampYears.userId, userId), eq(memberCampYears.year, currentYear)),
      columns: { ticketStatus: true, isBuildWeek: true, attendanceResponse: true },
    }),
    db
      .select({ year: memberCampYears.year })
      .from(memberCampYears)
      .where(eq(memberCampYears.userId, userId))
      .orderBy(asc(memberCampYears.year)),
    db
      .select({
        hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues,
        hasPaidRvDues: memberDuesStatus.hasPaidRvDues,
        ownsRvShelter: memberDuesStatus.ownsRvShelter,
      })
      .from(memberDuesStatus)
      .where(and(eq(memberDuesStatus.userId, userId), eq(memberDuesStatus.year, currentYear)))
      .limit(1),
    db
      .select({ shelterType: shelters.shelterType })
      .from(shelters)
      .where(and(eq(shelters.ownerUserId, userId), eq(shelters.year, currentYear)))
      .limit(1),
    db
      .select({ id: documents.id })
      .from(documents)
      .where(
        and(eq(documents.requiresEsignature, true), eq(documents.isActive, true), eq(documents.year, currentYear)),
      ),
    db
      .select({ documentId: documentSignatures.documentId })
      .from(documentSignatures)
      .where(eq(documentSignatures.userId, userId)),
  ]);

  const yearsAttended = yearsRows.map((r) => r.year);
  const duesStatus = duesRows[0] ?? null;
  const shelter = shelterRows[0] ?? null;
  const requiredDocs = requiredDocsRows;
  const signedDocs = signedDocsRows;

  const signedIds = new Set(signedDocs.map((s) => s.documentId));
  const hasUnsigned = requiredDocs.some((d) => !signedIds.has(d.id));

  const traits: Record<string, unknown> = {
    email: profile.email,
    firstName: profile.firstName ?? "",
    lastName: profile.lastName ?? "",
    name: profile.name,
    role: profile.role ?? "member",
    status: profile.status ?? "unknown",
    isAttendingThisYear: campYear?.attendanceResponse === "attending",
    homeCity: profile.homeCity,
    playaName: profile.playaName,
    phone: profile.phone,
    createdAt: profile.createdAt,
    yearJoined: profile.yearJoined,
    yearsAttended,
    emailMarketingOptIn: profile.emailMarketingOptIn,
    ticketStatus: campYear?.ticketStatus ?? null,
    selectedDuesTier: profile.selectedDuesTier,
    referralCode: profile.referralCode,
    hasPaidBaseDues: duesStatus?.hasPaidBaseDues === true,
    hasPaidRvDues: duesStatus?.hasPaidRvDues === true,
    ownsRvShelter: duesStatus?.ownsRvShelter === true,
    shelterType: shelter?.shelterType ?? "none",
    hasLoggedIn: true,
    isBuildWeek: campYear?.isBuildWeek ?? false,
    hasUnsignedDocuments: hasUnsigned,
  };

  identify(userId, traits);
}
