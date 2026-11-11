import { annualRows } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  documentSignatures,
  documents,
  memberCampYears,
  profiles,
  shelterAssignments,
  shelters,
} from "@playa-os/db/schema";
import { and, eq, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";

import { parseWaiverContent } from "../waivers/types";

export interface AdminBikeInterestProfile {
  name: string | null;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  dietaryRestrictions: string[] | null;
  tshirtSize: string | null;
  onboardingPasswordDone: boolean | null;
}

export interface AdminBikeInterestRow {
  userId: string;
  wantsBikeRental: boolean | null;
  bikeTypePreference: string | null;
  arrivalDate: string | null;
  attendanceResponse: string | null;
  transportMode: string | null;
  shelterWizardDone: boolean | null;
  hasConfirmedShelter: boolean;
  hasUnsignedDocuments: boolean;
  profiles: AdminBikeInterestProfile | null;
}

export function hasDocumentContent(document: {
  content: unknown;
  filePath: string | null;
  externalUrl: string | null;
}): boolean {
  if (document.filePath || document.externalUrl) return true;
  if (typeof document.content === "string") return document.content.trim().length > 0;
  const parsed = parseWaiverContent(document.content);
  return parsed.success && parsed.data.sections.length > 0;
}

/** Waffles survey readiness projection. Declined attendance and broken required documents do not block nudges. */
export async function listAdminBikeInterest(orgId: string, year: number): Promise<AdminBikeInterestRow[]> {
  const [rows, confirmed, requiredDocs] = await Promise.all([
    dbAdmin
      .select({
        userId: memberCampYears.userId,
        wantsBikeRental: memberCampYears.wantsBikeRental,
        bikeTypePreference: memberCampYears.bikeTypePreference,
        arrivalDate: memberCampYears.arrivalDate,
        attendanceResponse: memberCampYears.attendanceResponse,
        transportMode: memberCampYears.transportMode,
        shelterWizardDone: memberCampYears.shelterWizardDone,
        profiles: {
          name: profiles.name,
          email: profiles.email,
          firstName: profiles.firstName,
          lastName: profiles.lastName,
          phone: profiles.phone,
          emergencyContactName: profiles.emergencyContactName,
          emergencyContactPhone: profiles.emergencyContactPhone,
          dietaryRestrictions: profiles.dietaryRestrictions,
          tshirtSize: profiles.tshirtSize,
          onboardingPasswordDone: profiles.onboardingPasswordDone,
        },
      })
      .from(memberCampYears)
      .innerJoin(profiles, and(eq(profiles.id, memberCampYears.userId), eq(profiles.orgId, orgId)))
      .where(
        and(
          eq(memberCampYears.orgId, orgId),
          eq(memberCampYears.year, year),
          or(isNull(memberCampYears.attendanceResponse), ne(memberCampYears.attendanceResponse, "not_attending")),
        ),
      ),
    dbAdmin
      .select({ userId: shelterAssignments.userId })
      .from(shelterAssignments)
      .innerJoin(
        shelters,
        and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, orgId), annualRows(shelters, year)),
      )
      .where(and(eq(shelterAssignments.orgId, orgId), eq(shelterAssignments.status, "confirmed"))),
    dbAdmin
      .select({
        id: documents.id,
        content: documents.content,
        filePath: documents.filePath,
        externalUrl: documents.externalUrl,
      })
      .from(documents)
      .where(
        and(
          eq(documents.orgId, orgId),
          annualRows(documents, year),
          eq(documents.isActive, true),
          isNotNull(documents.publishedAt),
          eq(documents.documentType, "required"),
        ),
      ),
  ]);
  const requiredIds = requiredDocs.filter(hasDocumentContent).map((document) => document.id);
  const signatures =
    requiredIds.length === 0
      ? []
      : await dbAdmin
          .select({ userId: documentSignatures.userId, documentId: documentSignatures.documentId })
          .from(documentSignatures)
          .where(and(eq(documentSignatures.orgId, orgId), inArray(documentSignatures.documentId, requiredIds)));
  return withReadiness(rows, { confirmed, requiredIds, signatures });
}

export interface ReadinessSources {
  confirmed: { userId: string }[];
  requiredIds: string[];
  signatures: { userId: string | null; documentId: string }[];
}

/** Attach shelter and document readiness to interest rows. Shared by the annual and event readers. */
export function withReadiness(
  rows: Omit<AdminBikeInterestRow, "hasConfirmedShelter" | "hasUnsignedDocuments">[],
  { confirmed, requiredIds, signatures }: ReadinessSources,
): AdminBikeInterestRow[] {
  const signedByUser = new Map<string, Set<string>>();
  for (const signature of signatures) {
    if (!signature.userId) continue;
    const signed = signedByUser.get(signature.userId) ?? new Set<string>();
    signed.add(signature.documentId);
    signedByUser.set(signature.userId, signed);
  }
  const confirmedIds = new Set(confirmed.map((row) => row.userId));
  return rows.map((row) => ({
    ...row,
    hasConfirmedShelter: confirmedIds.has(row.userId),
    hasUnsignedDocuments: requiredIds.some((id) => !signedByUser.get(row.userId)?.has(id)),
  }));
}
