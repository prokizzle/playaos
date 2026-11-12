import { annualRows } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  campParticipationDetails,
  campSettings,
  documentSignatures,
  documents,
  eventParticipations,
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
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { and, asc, eq, gte, inArray, isNotNull, or, type SQL } from "drizzle-orm";

import { importantDatesScopeCondition } from "../dates/important-dates-scope";
import { SIGNABLE_DOCUMENT_TYPES } from "../documents/document-types";
import { memberOwnsSignature } from "../documents/event-signature";
import { memberRequiredDocumentScope } from "../documents/member-document-scope";
import { fetchGateCheckInput } from "../gates/server";
import type { ResolvedReadScope } from "../org/resolved-read-scope";
import { shiftScopeWhere } from "../shifts/scope";
import { documentWaiverScope, type ScopedDocument } from "../waivers/document-scope";
import { interpolateWaiverContent, interpolateWaiverString } from "../waivers/interpolate";
import { parseWaiverContent } from "../waivers/types";
import { getWaiverVars } from "../waivers/vars";
import {
  loadEventCapabilityContext,
  loadYearMainEventProfileFieldApplicability,
  profileFieldApplicability,
} from "./event-requirement-status";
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

/**
 * The scope's e-signature documents and the member's signatures on them. Documents follow the
 * portal's `memberRequiredDocumentScope`: an event reads its own, and its year's reusable (event-less)
 * ones, waivers included, only when the member holds an application to the event. On an event only signatures made for
 * it count, as the portal gate reads them, so a same-year event B signature, or a legacy one, never
 * satisfies event A. The annual path reads the year's event-less documents.
 */
export async function requiredDocuments({ orgId, profileId }: MemberReadContext, scope: ResolvedReadScope) {
  const eventId = scope.kind === "event" ? scope.eventId : undefined;
  const [rows, signed] = await Promise.all([
    dbAdmin.query.documents.findMany({
      where: and(
        eq(documents.orgId, orgId),
        memberRequiredDocumentScope(orgId, profileId, scope),
        eq(documents.isActive, true),
        isNotNull(documents.publishedAt),
        inArray(documents.documentType, [...SIGNABLE_DOCUMENT_TYPES]),
        eq(documents.requiresEsignature, true),
      ),
      columns: {
        id: true,
        name: true,
        description: true,
        content: true,
        filePath: true,
        externalUrl: true,
        // Each document's placeholders render in its own scope, as the signed PDF does.
        year: true,
        eventId: true,
      },
    }),
    dbAdmin.query.documentSignatures.findMany({
      where: and(
        eq(documentSignatures.orgId, orgId),
        // The member's own signature, or an anonymous embed one on their application (playa-0i3qp.11.49).
        memberOwnsSignature(orgId, profileId),
        eventId ? eq(documentSignatures.eventId, eventId) : undefined,
      ),
      columns: { documentId: true },
    }),
  ]);
  const signedIds = new Set(signed.map((row) => row.documentId));
  return { all: rows, unsigned: rows.filter((row) => !signedIds.has(row.id)), signedIds: [...signedIds] };
}

/** An event's shelter assignment, or a year's on the annual path. */
async function assignedShelters(
  { orgId, profileId }: MemberReadContext,
  scope: ResolvedReadScope,
  confirmedOnly: boolean,
) {
  const shelterScope: SQL | undefined =
    scope.kind === "event"
      ? and(eq(shelters.eventId, scope.eventId), eq(shelterAssignments.eventId, scope.eventId))
      : annualRows(shelters, scope.year);
  const [assignment] = await dbAdmin
    .select({ id: shelterAssignments.id })
    .from(shelterAssignments)
    .innerJoin(shelters, and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, orgId)))
    .where(
      and(
        eq(shelterAssignments.orgId, orgId),
        eq(shelterAssignments.userId, profileId),
        shelterScope,
        confirmedOnly ? eq(shelterAssignments.status, "confirmed") : undefined,
      ),
    )
    .limit(1);
  return assignment ?? null;
}

/** The member's attendance answer and camp details for one event, or null when not a participant. */
async function eventParticipation({ orgId, profileId }: MemberReadContext, eventId: string) {
  const [row] = await dbAdmin
    .select({
      attendanceResponse: eventParticipations.attendanceResponse,
      transportMode: campParticipationDetails.transportMode,
      shelterWizardDone: campParticipationDetails.shelterWizardDone,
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
        eq(eventParticipations.profileId, profileId),
        // Declined and cancelled rows keep their answers; they count as no participation.
        inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
      ),
    )
    .limit(1);
  return row ?? null;
}

interface CampState {
  campYear: {
    attendanceResponse: string | null;
    transportMode: string | null;
    shelterWizardDone: boolean | null;
  } | null;
  confirmedShelterAssignment: { id: string } | null;
  profileFields: { dietary: boolean; tshirtSize: boolean } | undefined;
}

/**
 * The member's attendance, transport and shelter state in the scope. An event reads its
 * participation and camp details (the portal gate's source); a member with no participation in
 * the event has no state, as a member with no camp-year row has on the annual path.
 */
async function loadCampState(context: MemberReadContext, scope: ResolvedReadScope): Promise<CampState> {
  if (scope.kind === "event") {
    const [participation, capability, confirmedShelterAssignment] = await Promise.all([
      eventParticipation(context, scope.eventId),
      loadEventCapabilityContext(context.orgId, scope.eventId),
      assignedShelters(context, scope, true),
    ]);
    return {
      campYear: participation,
      confirmedShelterAssignment,
      profileFields: profileFieldApplicability(capability),
    };
  }
  const [campYear, confirmedShelterAssignment, profileFields] = await Promise.all([
    dbAdmin.query.memberCampYears.findFirst({
      where: and(
        eq(memberCampYears.orgId, context.orgId),
        eq(memberCampYears.userId, context.profileId),
        eq(memberCampYears.year, scope.year),
      ),
      columns: { transportMode: true, attendanceResponse: true, shelterWizardDone: true },
    }),
    assignedShelters(context, scope, true),
    loadYearMainEventProfileFieldApplicability(context.orgId, scope.year),
  ]);
  return { campYear: campYear ?? null, confirmedShelterAssignment, profileFields };
}

/** Gate data is fetched separately from the dashboard so blocked members do not pay for both. */
async function getMemberPreparation(context: MemberReadContext, scope: ResolvedReadScope) {
  const { year } = scope;
  const [profile, { campYear, confirmedShelterAssignment, profileFields }] = await Promise.all([
    getSelfProfile(context),
    loadCampState(context, scope),
  ]);
  const required =
    profile.role !== "applicant" && campYear?.attendanceResponse !== "not_attending"
      ? await requiredDocuments(context, scope)
      : { all: [], unsigned: [], signedIds: [] };
  const gates = buildMemberGatePlan({
    year,
    profile,
    campYear,
    documents: required.all,
    signedDocumentIds: required.signedIds,
    hasConfirmedShelter: confirmedShelterAssignment !== null,
    profileFieldApplicability: profileFields,
  });
  return { year, profile, campYear, confirmedShelterAssignment, gates, required };
}

/**
 * Waiver variables per document scope, loaded once per distinct scope. A document with no stamped
 * year is the scope event's own, whose comparison year is the scope year (as the portal documents
 * page renders it), so `documentWaiverScope` never needs its event lookup here.
 */
function waiverVarsByDocumentScope(orgId: string, scopeYear: number) {
  const cache = new Map<string, ReturnType<typeof getWaiverVars>>();
  return async (document: ScopedDocument) => {
    const scope = await documentWaiverScope(orgId, { ...document, year: document.year ?? scopeYear });
    const key = scope.kind === "event" ? `event:${scope.eventId}:${scope.year}` : `annual:${scope.year}`;
    const cached = cache.get(key) ?? getWaiverVars(orgId, scope);
    cache.set(key, cached);
    return cached;
  };
}

/** Status reads must not depend on rendering the content of a later gate. */
export async function getMemberGatePlan(context: MemberReadContext, scope: ResolvedReadScope) {
  return (await getMemberPreparation(context, scope)).gates;
}

export async function getMemberBootstrap(context: MemberReadContext, scope: ResolvedReadScope) {
  const { required, ...snapshot } = await getMemberPreparation(context, scope);
  if (snapshot.gates.nextGate !== "documents") return { ...snapshot, unsignedDocuments: [] };
  const varsFor = waiverVarsByDocumentScope(context.orgId, scope.year);
  const unsignedDocuments = await Promise.all(
    required.unsigned.map(async ({ year, eventId, ...row }) => {
      if (row.content === null) return { ...row, content: null };
      // Not the request scope: a 2027 event can hold a 2026-stamped document, and the preview must
      // show the year the signed PDF will (documentWaiverScope).
      const vars = await varsFor({ year, eventId });
      if (typeof row.content === "string") return { ...row, content: interpolateWaiverString(row.content, vars) };
      const parsed = parseWaiverContent(row.content);
      // A malformed required document must fail closed instead of bypassing signing.
      if (!parsed.success) throw new Error(`Invalid required document content: ${row.id}`);
      return { ...row, content: interpolateWaiverContent(parsed.data, vars) };
    }),
  );
  return { ...snapshot, unsignedDocuments };
}

export async function getMemberDashboard(context: MemberReadContext, scope: ResolvedReadScope) {
  const { orgId, profileId } = context;
  const { year } = scope;
  const eventId = scope.kind === "event" ? scope.eventId : undefined;
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const [profile, gateInput, pendingDocuments, shelter, upcomingShifts, dates, meetingRows, rsvps, settings, history] =
    await Promise.all([
      getSelfProfile(context),
      fetchGateCheckInput(profileId, orgId, scope),
      requiredDocuments(context, scope),
      assignedShelters(context, scope, false),
      dbAdmin
        .select({ id: shiftSignups.id })
        .from(shiftSignups)
        .innerJoin(shifts, and(eq(shifts.id, shiftSignups.shiftId), eq(shifts.orgId, orgId)))
        .where(
          and(
            eq(shiftSignups.orgId, orgId),
            eq(shiftSignups.userId, profileId),
            eq(shifts.isPublished, true),
            // The scope's shifts only: an event's, or the year's event-less ones (ADR-132).
            shiftScopeWhere(eventId ? { year, eventId } : { year }),
            gte(shifts.shiftDate, today),
          ),
        )
        .limit(3),
      dbAdmin.query.importantDates.findMany({
        where: and(
          eq(importantDates.orgId, orgId),
          importantDatesScopeCondition(orgId, scope),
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
            eventId ? eq(meetings.eventId, eventId) : annualRows(meetings, year),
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
