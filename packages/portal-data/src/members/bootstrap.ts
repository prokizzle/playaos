import { dbAdmin } from "@playa-os/db/client";
import {
  campSettings,
  documentSignatures,
  documents,
  importantDates,
  meetingDateOptions,
  meetingRsvps,
  meetings,
  memberCampYears,
  profiles,
  shelterAssignments,
  shelters,
  shiftSignups,
  shifts,
} from "@playa-os/db/schema";
import { and, asc, eq, gte, inArray, isNotNull, or } from "drizzle-orm";

import { SIGNABLE_DOCUMENT_TYPES } from "../documents/document-types";
import { fetchGateCheckInput } from "../gates/server";
import { getActiveCampYear } from "../queries/active-year";
import { interpolateWaiverContent, interpolateWaiverString } from "../waivers/interpolate";
import { parseWaiverContent } from "../waivers/types";
import { getWaiverVars } from "../waivers/vars";
import { loadYearMainEventProfileFieldApplicability } from "./event-requirement-status";
import { buildMemberGatePlan } from "./onboarding-gates";

export interface MemberReadContext {
  orgId: string;
  profileId: string;
}

/** Explicit self projection: never return the profile row, which contains tokens. */
async function getSelfProfile({ orgId, profileId }: MemberReadContext) {
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    columns: {
      id: true,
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
      playaName: true,
      homeCity: true,
      bio: true,
      referralCode: true,
      otherAllergies: true,
      hasEpipen: true,
    },
  });
  if (!profile) throw new Error("Member profile not found");
  return profile;
}

async function requiredDocuments({ orgId, profileId }: MemberReadContext, year: number) {
  const [rows, signed] = await Promise.all([
    dbAdmin.query.documents.findMany({
      where: and(
        eq(documents.orgId, orgId),
        eq(documents.year, year),
        eq(documents.isActive, true),
        isNotNull(documents.publishedAt),
        inArray(documents.documentType, [...SIGNABLE_DOCUMENT_TYPES]),
        eq(documents.requiresEsignature, true),
      ),
      columns: { id: true, name: true, description: true, content: true, filePath: true, externalUrl: true },
    }),
    dbAdmin.query.documentSignatures.findMany({
      where: and(eq(documentSignatures.orgId, orgId), eq(documentSignatures.userId, profileId)),
      columns: { documentId: true },
    }),
  ]);
  const signedIds = new Set(signed.map((row) => row.documentId));
  return { all: rows, unsigned: rows.filter((row) => !signedIds.has(row.id)), signedIds: [...signedIds] };
}

async function assignedShelters({ orgId, profileId }: MemberReadContext, year: number, confirmedOnly: boolean) {
  const [assignment] = await dbAdmin
    .select({ id: shelterAssignments.id })
    .from(shelterAssignments)
    .innerJoin(shelters, and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, orgId)))
    .where(
      and(
        eq(shelterAssignments.orgId, orgId),
        eq(shelterAssignments.userId, profileId),
        eq(shelters.year, year),
        confirmedOnly ? eq(shelterAssignments.status, "confirmed") : undefined,
      ),
    )
    .limit(1);
  return assignment ?? null;
}

/** Gate data is fetched separately from the dashboard so blocked members do not pay for both. */
async function getMemberPreparation(context: MemberReadContext) {
  const year = await getActiveCampYear(context.orgId);
  const [profile, campYear, confirmedShelterAssignment, profileFields] = await Promise.all([
    getSelfProfile(context),
    dbAdmin.query.memberCampYears.findFirst({
      where: and(
        eq(memberCampYears.orgId, context.orgId),
        eq(memberCampYears.userId, context.profileId),
        eq(memberCampYears.year, year),
      ),
      columns: { transportMode: true, attendanceResponse: true, shelterWizardDone: true },
    }),
    assignedShelters(context, year, true),
    loadYearMainEventProfileFieldApplicability(context.orgId, year),
  ]);
  const required =
    profile.role !== "applicant" && campYear?.attendanceResponse !== "not_attending"
      ? await requiredDocuments(context, year)
      : { all: [], unsigned: [], signedIds: [] };
  const gates = buildMemberGatePlan({
    year,
    profile,
    campYear: campYear ?? null,
    documents: required.all,
    signedDocumentIds: required.signedIds,
    hasConfirmedShelter: confirmedShelterAssignment !== null,
    profileFieldApplicability: profileFields,
  });
  return { year, profile, campYear: campYear ?? null, confirmedShelterAssignment, gates, required };
}

/** Status reads must not depend on rendering the content of a later gate. */
export async function getMemberGatePlan(context: MemberReadContext) {
  return (await getMemberPreparation(context)).gates;
}

export async function getMemberBootstrap(context: MemberReadContext) {
  const { required, ...snapshot } = await getMemberPreparation(context);
  if (snapshot.gates.nextGate !== "documents") return { ...snapshot, unsignedDocuments: [] };
  const vars = await getWaiverVars(context.orgId, { kind: "annual", year: snapshot.year });
  const unsignedDocuments = required.unsigned.map((row) => {
    if (typeof row.content === "string") return { ...row, content: interpolateWaiverString(row.content, vars) };
    if (row.content === null) return { ...row, content: null };
    const parsed = parseWaiverContent(row.content);
    // A malformed required document must fail closed instead of bypassing signing.
    if (!parsed.success) throw new Error(`Invalid required document content: ${row.id}`);
    return { ...row, content: interpolateWaiverContent(parsed.data, vars) };
  });
  return { ...snapshot, unsignedDocuments };
}

export async function getMemberDashboard(context: MemberReadContext) {
  const { orgId, profileId } = context;
  const year = await getActiveCampYear(orgId);
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const [profile, gateInput, pendingDocuments, shelter, upcomingShifts, dates, meetingRows, rsvps, settings, history] =
    await Promise.all([
      getSelfProfile(context),
      fetchGateCheckInput(profileId, orgId, { kind: "annual", year }),
      requiredDocuments(context, year),
      assignedShelters(context, year, false),
      dbAdmin
        .select({ id: shiftSignups.id })
        .from(shiftSignups)
        .innerJoin(shifts, and(eq(shifts.id, shiftSignups.shiftId), eq(shifts.orgId, orgId)))
        .where(
          and(
            eq(shiftSignups.orgId, orgId),
            eq(shiftSignups.userId, profileId),
            eq(shifts.isPublished, true),
            gte(shifts.shiftDate, today),
          ),
        )
        .limit(3),
      dbAdmin.query.importantDates.findMany({
        where: and(
          eq(importantDates.orgId, orgId),
          eq(importantDates.year, year),
          eq(importantDates.isVisible, true),
          or(gte(importantDates.date, today), gte(importantDates.endDate, today)),
        ),
        columns: { id: true, title: true, date: true },
        orderBy: [asc(importantDates.date)],
        limit: 5,
      }),
      dbAdmin
        .select({
          id: meetings.id,
          title: meetings.title,
          isMandatory: meetings.isMandatory,
          targetGroup: meetings.targetGroup,
          startsAt: meetingDateOptions.startsAt,
        })
        .from(meetings)
        .innerJoin(
          meetingDateOptions,
          and(eq(meetingDateOptions.meetingId, meetings.id), eq(meetingDateOptions.orgId, orgId)),
        )
        .where(
          and(
            eq(meetings.orgId, orgId),
            eq(meetings.year, year),
            eq(meetings.isActive, true),
            gte(meetingDateOptions.startsAt, now.toISOString()),
          ),
        )
        .orderBy(asc(meetingDateOptions.startsAt)),
      dbAdmin.query.meetingRsvps.findMany({
        where: and(eq(meetingRsvps.orgId, orgId), eq(meetingRsvps.userId, profileId)),
        columns: { meetingId: true },
      }),
      dbAdmin.query.campSettings.findMany({
        where: and(
          eq(campSettings.orgId, orgId),
          inArray(campSettings.key, ["whatsapp_invite_url", "instagram_url", "camp_list_url"]),
        ),
        columns: { key: true, value: true },
      }),
      dbAdmin.query.memberCampYears.findMany({
        where: and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.userId, profileId)),
        columns: { year: true },
        orderBy: [asc(memberCampYears.year)],
      }),
    ]);
  const rsvpedIds = new Set(rsvps.map((row) => row.meetingId));
  const seen = new Set<string>();
  const upcomingMeetings = meetingRows
    .filter((row) => {
      if (row.targetGroup === "admins" && profile.role !== "admin" && profile.role !== "super_admin") return false;
      if (seen.has(row.id)) return false;
      seen.add(row.id);
      return true;
    })
    .slice(0, 3)
    .map((row) => ({
      id: row.id,
      title: row.title,
      isMandatory: row.isMandatory,
      earliestDate: row.startsAt,
      hasRsvped: rsvpedIds.has(row.id),
    }));
  return {
    year,
    profile,
    gateInput: { ...gateInput, hasProfilePhoto: !!profile.profilePhotoPath },
    pendingDocuments: pendingDocuments.unsigned.map(({ id, name }) => ({ id, name })),
    hasShelterAssignment: !!shelter,
    upcomingShiftCount: upcomingShifts.length,
    importantDates: dates,
    upcomingMeetings,
    campSettings: Object.fromEntries(
      settings.filter((row) => typeof row.value === "string").map((row) => [row.key, row.value as string]),
    ),
    yearsAttended: history.map((row) => row.year),
  };
}
