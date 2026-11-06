/**
 * Event capability and event-requirement status shared by the member portal gate
 * (getMemberEventReadiness) and bulk/scheduled readiness (fetchEventMemberReadiness), so both
 * apply the same camp-logistics policy, first-timer rule and completion-version rule.
 */

import { isEventFeatureEnabled } from "@playa-os/casl/features";
import { dbAdmin } from "@playa-os/db/client";
import {
  eventParticipations,
  eventRequirementCompletions,
  eventRequirements,
  events,
  legacyCampYearDetails,
  organizations,
} from "@playa-os/db/schema";
import { and, asc, eq, inArray, isNotNull, lt, or, type SQL } from "drizzle-orm";

import { eventEndedBefore } from "./prior-attendance";

export type EventRequirementCompletionMode = "self_attest" | "admin_confirm";

export interface MemberEventRequirement {
  id: string;
  title: string;
  description: string | null;
  completionMode: EventRequirementCompletionMode;
  templateVersion: number;
  completed: boolean;
}

export interface RequiredEventRequirement {
  id: string;
  title: string;
  description: string | null;
  firstTimerOnly: boolean;
  completionMode: EventRequirementCompletionMode;
  templateVersion: number;
}

/**
 * Narrow the stored mode (event_requirements_completion_mode_check allows exactly these two).
 * Anything unexpected is treated as organizer-confirmed, so the member is never asked to self-attest it.
 */
export function toCompletionMode(mode: string): EventRequirementCompletionMode {
  return mode === "self_attest" ? "self_attest" : "admin_confirm";
}

export interface EventRequirementCompletion {
  profileId: string;
  requirementId: string;
  requirementVersion: number;
}

interface CapabilityOrg {
  preset: string | null;
  features: unknown;
}

interface CapabilityEvent {
  preset: string | null;
  featureOverrides: Record<string, boolean> | null;
  startDate: string | null;
}

export interface EventCapabilityContext {
  org: CapabilityOrg | undefined;
  event: CapabilityEvent | undefined;
}

export async function loadEventCapabilityContext(orgId: string, eventId: string): Promise<EventCapabilityContext> {
  const [org, event] = await Promise.all([
    dbAdmin.query.organizations.findFirst({
      where: eq(organizations.id, orgId),
      columns: { preset: true, features: true },
    }),
    dbAdmin.query.events.findFirst({
      where: and(eq(events.orgId, orgId), eq(events.id, eventId)),
      columns: { preset: true, featureOverrides: true, startDate: true },
    }),
  ]);
  return { org, event };
}

function isEventCapabilityEnabled(
  { org, event }: EventCapabilityContext,
  feature: "ShelterManagement" | "KitchenManagement",
): boolean {
  return (
    !!org &&
    !!event &&
    isEventFeatureEnabled({
      orgFeatures: org.features as Record<string, unknown> | null,
      orgPreset: org.preset,
      eventPreset: event.preset,
      eventOverrides: event.featureOverrides,
      feature,
    })
  );
}

/**
 * Camp logistics (shelters, transport, attendance dates, shirt size) follow the event's effective
 * ShelterManagement capability.
 */
export function isEventCampLogisticsEnabled(ctx: EventCapabilityContext): boolean {
  return isEventCapabilityEnabled(ctx, "ShelterManagement");
}

/** Dietary restrictions follow the event's effective KitchenManagement capability. */
export function isEventKitchenEnabled(ctx: EventCapabilityContext): boolean {
  return isEventCapabilityEnabled(ctx, "KitchenManagement");
}

export interface ProfileFieldApplicability {
  dietary: boolean;
  tshirtSize: boolean;
}

/** Profile fields an event asks for: shirt size with camp logistics, dietary with the kitchen. */
export function profileFieldApplicability(ctx: EventCapabilityContext): ProfileFieldApplicability {
  return { dietary: isEventKitchenEnabled(ctx), tshirtSize: isEventCampLogisticsEnabled(ctx) };
}

/**
 * Profile-field applicability for an annual (year-keyed) surface, from the year's single legacy
 * main event. No main event, or more than one, returns undefined so callers keep requiring both
 * (ADR-132: never choose between candidate events).
 */
export async function loadYearMainEventProfileFieldApplicability(
  orgId: string,
  year: number,
): Promise<ProfileFieldApplicability | undefined> {
  const mainEvents = await dbAdmin
    .select({ eventId: legacyCampYearDetails.eventId })
    .from(legacyCampYearDetails)
    .where(and(eq(legacyCampYearDetails.orgId, orgId), eq(legacyCampYearDetails.sourceYear, year)))
    .limit(2);
  if (mainEvents.length !== 1) return undefined;
  return profileFieldApplicability(await loadEventCapabilityContext(orgId, mainEvents[0].eventId));
}

/** Year an event compares against for legacy prior attendance: its camp-year provenance, else its start year. */
export async function loadEventComparisonYear(
  orgId: string,
  eventId: string,
  startDate: string | null | undefined,
): Promise<number | null> {
  const legacySourceYear = await dbAdmin.query.legacyCampYearDetails.findFirst({
    where: and(eq(legacyCampYearDetails.orgId, orgId), eq(legacyCampYearDetails.eventId, eventId)),
    columns: { sourceYear: true },
  });
  return legacySourceYear?.sourceYear ?? (startDate ? Number(startDate.slice(0, 4)) : null);
}

export async function listRequiredEventRequirements(
  orgId: string,
  eventId: string,
): Promise<RequiredEventRequirement[]> {
  const rows = await dbAdmin
    .select({
      id: eventRequirements.id,
      title: eventRequirements.title,
      description: eventRequirements.description,
      firstTimerOnly: eventRequirements.firstTimerOnly,
      completionMode: eventRequirements.completionMode,
      templateVersion: eventRequirements.templateVersion,
    })
    .from(eventRequirements)
    .where(
      and(
        eq(eventRequirements.orgId, orgId),
        eq(eventRequirements.eventId, eventId),
        eq(eventRequirements.required, true),
      ),
    )
    .orderBy(asc(eventRequirements.sortOrder), asc(eventRequirements.id));
  return rows.map((row) => ({ ...row, completionMode: toCompletionMode(row.completionMode) }));
}

/** Completions for one event; narrowed to one profile when `profileId` is given. */
export function listEventRequirementCompletions(
  orgId: string,
  eventId: string,
  profileId?: string,
): Promise<EventRequirementCompletion[]> {
  return dbAdmin
    .select({
      profileId: eventRequirementCompletions.profileId,
      requirementId: eventRequirementCompletions.requirementId,
      requirementVersion: eventRequirementCompletions.requirementVersion,
    })
    .from(eventRequirementCompletions)
    .where(
      and(
        eq(eventRequirementCompletions.orgId, orgId),
        eq(eventRequirementCompletions.eventId, eventId),
        profileId ? eq(eventRequirementCompletions.profileId, profileId) : undefined,
      ),
    );
}

/**
 * Profiles that attended an earlier event of this org (they are not first-timers here).
 * Narrowed to one profile when `profileId` is given.
 */
export async function listProfilesWithPriorAttendance(input: {
  orgId: string;
  startDate: string | null | undefined;
  comparisonYear: number | null;
  profileId?: string;
}): Promise<Set<string>> {
  const { orgId, startDate, comparisonYear, profileId } = input;
  if (!startDate && comparisonYear === null) return new Set();
  const earlier: SQL | undefined = or(
    startDate ? eventEndedBefore(startDate) : undefined,
    comparisonYear !== null
      ? and(isNotNull(legacyCampYearDetails.sourceYear), lt(legacyCampYearDetails.sourceYear, comparisonYear))
      : undefined,
  );
  const query = dbAdmin
    .selectDistinct({ profileId: eventParticipations.profileId })
    .from(eventParticipations)
    .innerJoin(events, and(eq(events.orgId, eventParticipations.orgId), eq(events.id, eventParticipations.eventId)))
    .leftJoin(
      legacyCampYearDetails,
      and(eq(legacyCampYearDetails.orgId, events.orgId), eq(legacyCampYearDetails.eventId, events.id)),
    )
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        profileId ? eq(eventParticipations.profileId, profileId) : undefined,
        inArray(eventParticipations.status, ["confirmed", "legacy_unknown"]),
        eq(eventParticipations.attendanceResponse, "attending"),
        earlier,
      ),
    );
  const rows = await (profileId ? query.limit(1) : query);
  return new Set(rows.map((row) => row.profileId));
}

/**
 * Applicable requirements for one member: first-timer-only items drop for returning members, and a
 * completion counts only when it matches the requirement's current template version.
 */
export function resolveMemberEventRequirements(
  requirements: readonly RequiredEventRequirement[],
  completions: readonly Pick<EventRequirementCompletion, "requirementId" | "requirementVersion">[],
  hasPriorAttendance: boolean,
): MemberEventRequirement[] {
  const completionVersions = new Map(
    completions.map((completion) => [completion.requirementId, completion.requirementVersion]),
  );
  return requirements
    .filter((requirement) => !requirement.firstTimerOnly || !hasPriorAttendance)
    .map((requirement) => ({
      id: requirement.id,
      title: requirement.title,
      description: requirement.description,
      completionMode: requirement.completionMode,
      templateVersion: requirement.templateVersion,
      completed: completionVersions.get(requirement.id) === requirement.templateVersion,
    }));
}
