import { dbAdmin } from "@playa-os/db/client";
import {
  campSettings,
  documentSignatures,
  documents,
  memberCampYears,
  organizations,
  profiles,
  shelterAssignments,
  shelters,
} from "@playa-os/db/schema";
import { isNotAttending } from "@playa-os/portal-data/contracts/attendance";
import { type CustomFieldDefinition, parseCustomFieldDefinitions } from "@playa-os/portal-data/contracts/custom-fields";
import { SIGNABLE_DOCUMENT_TYPES } from "@playa-os/portal-data/documents/document-types";
import type { AttendanceResponse } from "@playa-os/portal-data/queries/camp-years";
import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { and, eq, inArray, isNotNull } from "drizzle-orm";

/**
 * Loads everything MemberLayout needs to decide which onboarding gate to render
 * (PLA-815, parity with waffles-admin #328). Extracted from layout.tsx so the data
 * loading is unit-testable without rendering, and so non-blocking read failures are
 * captured (and logged by the caller) instead of taking down the whole portal shell.
 *
 * Error-handling regimes:
 *   - Non-blocking (profile / campYear / org / confirmed-shelter): captured in `errors`,
 *     the page still renders in a degraded state.
 *   - Blocking (required-docs / signatures): thrown — the document gate can't render
 *     correctly without them, so the error must reach the boundary rather than route the
 *     member into the wrong state.
 *
 * The conditional document + shelter fetches live here because they are data-fetching
 * decisions driven by data this loader already holds — notably: members who answered
 * "not_attending" have opted out of camp prep, so their doc/shelter gates are skipped.
 */
export interface MemberProfile {
  name: string | null;
  email: string;
  role: string | null;
  isDeveloper?: boolean | null;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  dietaryRestrictions?: string[] | null;
  tshirtSize?: string | null;
  profilePhotoPath?: string | null;
  onboardingPasswordDone?: boolean | null;
  customFields?: Record<string, string | string[] | boolean | number | null> | null;
}

export interface MemberCampYear {
  transportMode?: string | null;
  attendanceResponse?: AttendanceResponse | null;
  shelterWizardDone?: boolean | null;
}

export interface MemberOrg {
  logoUrl: string | null;
  heroUrl: string | null;
  name: string;
}

export interface UnsignedDocument {
  id: string;
  name: string;
  description: string | null;
  content?: WaiverContent | null;
  requires_esignature?: boolean;
}

export interface MemberContextErrors {
  profile: unknown | null;
  campYear: unknown | null;
  org: unknown | null;
  shelter: unknown | null;
  questionnaire: unknown | null;
}

export interface MemberContext {
  profile: MemberProfile | null;
  campYear: MemberCampYear | null;
  org: MemberOrg | null;
  unsignedDocs: UnsignedDocument[];
  hasConfirmedShelter: boolean;
  questionnaireDefinitions: CustomFieldDefinition[];
  errors: MemberContextErrors;
}

async function capture<T>(promise: Promise<T>): Promise<{ data: T | null; error: unknown | null }> {
  try {
    return { data: await promise, error: null };
  } catch (error) {
    return { data: null, error };
  }
}

export async function loadMemberContext(profileId: string, orgId: string, year: number): Promise<MemberContext> {
  const [profileResult, campYearResult, orgResult, questionnaireResult] = await Promise.all([
    capture(
      dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
        columns: {
          name: true,
          email: true,
          role: true,
          isDeveloper: true,
          firstName: true,
          lastName: true,
          phone: true,
          emergencyContactName: true,
          emergencyContactPhone: true,
          dietaryRestrictions: true,
          tshirtSize: true,
          profilePhotoPath: true,
          onboardingPasswordDone: true,
          customFields: true,
        },
      }),
    ),
    capture(
      dbAdmin.query.memberCampYears.findFirst({
        where: and(
          eq(memberCampYears.userId, profileId),
          eq(memberCampYears.year, year),
          eq(memberCampYears.orgId, orgId),
        ),
        columns: { transportMode: true, attendanceResponse: true, shelterWizardDone: true },
      }),
    ),
    capture(
      dbAdmin.query.organizations.findFirst({
        where: eq(organizations.id, orgId),
        columns: { logoUrl: true, heroUrl: true, name: true },
      }),
    ),
    capture(
      dbAdmin.query.campSettings.findFirst({
        where: and(eq(campSettings.orgId, orgId), eq(campSettings.key, "profile_custom_field_definitions")),
        columns: { value: true },
      }),
    ),
  ]);

  const profile = (profileResult.data ?? null) as MemberProfile | null;
  const campYear = (campYearResult.data ?? null) as MemberCampYear | null;
  const org = (orgResult.data ?? null) as MemberOrg | null;

  const errors: MemberContextErrors = {
    profile: profileResult.error,
    campYear: campYearResult.error,
    org: orgResult.error,
    shelter: null,
    questionnaire: questionnaireResult.error,
  };

  const isApplicant = profile?.role === "applicant";
  const hasAnsweredAttendance = campYear?.attendanceResponse != null;
  const needsAttendanceConfirmation = !isApplicant && !hasAnsweredAttendance;
  const isNotAttendingThisYear = isNotAttending(campYear?.attendanceResponse ?? null);

  // Camp-prep gates are skipped for applicants, members who haven't answered attendance
  // (they see the AttendanceGate), and members who opted out for the year.
  const campPrepRelevant = !isApplicant && !needsAttendanceConfirmation && !isNotAttendingThisYear;

  let unsignedDocs: UnsignedDocument[] = [];
  let shelterResultPromise: Promise<{ data: { id: string }[] | null; error: unknown | null }> = Promise.resolve({
    data: null,
    error: null,
  });

  if (campPrepRelevant) {
    if (!campYear?.shelterWizardDone) {
      shelterResultPromise = capture(
        dbAdmin
          .select({ id: shelterAssignments.id })
          .from(shelterAssignments)
          // Scope the JOIN by orgId too (not just the WHERE) so a cross-tenant shelterId
          // collision can't match another org's shelter row.
          .innerJoin(shelters, and(eq(shelterAssignments.shelterId, shelters.id), eq(shelters.orgId, orgId)))
          .where(
            and(
              eq(shelterAssignments.userId, profileId),
              eq(shelterAssignments.orgId, orgId),
              eq(shelterAssignments.status, "confirmed"),
              eq(shelters.year, year),
            ),
          )
          .limit(1),
      );
    }
    unsignedDocs = await loadUnsignedDocuments(profileId, orgId, year);
  }

  // Confirmed shelter assignment for the active year — only needed once the member is
  // past the doc gate, but it's cheap and keeps the gate computation in the layout simple.
  const shelterResult = await shelterResultPromise;
  errors.shelter = shelterResult.error;
  const hasConfirmedShelter = (shelterResult.data?.length ?? 0) > 0;

  return {
    profile,
    campYear,
    org,
    unsignedDocs,
    hasConfirmedShelter,
    questionnaireDefinitions: parseCustomFieldDefinitions(questionnaireResult.data?.value),
    errors,
  };
}

/**
 * Loads the member's unsigned, e-signature-required documents for the year. Throws on a
 * query failure (blocking) so a half-loaded gate can't route the member incorrectly.
 */
async function loadUnsignedDocuments(profileId: string, orgId: string, year: number): Promise<UnsignedDocument[]> {
  const [requiredDocs, signatures] = await Promise.all([
    dbAdmin.query.documents.findMany({
      where: and(
        eq(documents.year, year),
        eq(documents.isActive, true),
        isNotNull(documents.publishedAt),
        inArray(documents.documentType, SIGNABLE_DOCUMENT_TYPES),
        eq(documents.requiresEsignature, true),
        eq(documents.orgId, orgId),
      ),
      columns: { id: true, name: true, description: true, content: true, requiresEsignature: true },
    }),
    dbAdmin.query.documentSignatures.findMany({
      where: and(eq(documentSignatures.userId, profileId), eq(documentSignatures.orgId, orgId)),
      columns: { documentId: true },
    }),
  ]);

  const signedDocIds = new Set(signatures.map((s) => s.documentId));
  return requiredDocs
    .filter((d) => !signedDocIds.has(d.id))
    .map((d) => ({
      id: d.id,
      name: d.name,
      description: d.description,
      content: (d.content ?? null) as WaiverContent | null,
      requires_esignature: true,
    }));
}
