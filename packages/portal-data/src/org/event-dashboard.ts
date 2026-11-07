/**
 * Organizer readiness dashboard for one selected event: registration totals, required-preparation
 * readiness, staffing and shift coverage, read from canonical event-scoped rows.
 *
 * Every headline count is the length of the roster filtered the way its drilldown filters it, so a
 * number and its drilldown reconcile by construction. "Ready" means every applicable required
 * item is complete at its current version, the same rule as member readiness. Staffing is shown
 * beside readiness and is never part of it: no shift commitment is assumed.
 *
 * Reads through dbAdmin; the caller authorizes the organizer for this org and event.
 */

import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations, events, profiles, shiftSignups, shifts } from "@playa-os/db/schema";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { and, asc, eq, isNull, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";

import {
  type EventRequirementCompletion,
  listEventRequirementCompletions,
  listProfilesWithPriorAttendance,
  listRequiredEventRequirements,
  loadEventComparisonYear,
  resolveMemberEventRequirements,
} from "../members/event-requirement-status";
import {
  type EventShiftCoverageRow,
  type EventShiftCoverageSummary,
  loadEventShiftCoverage,
  summarizeEventShiftCoverage,
} from "../shifts/event-coverage";

export type EventParticipationStatus = typeof eventParticipations.$inferSelect.status;

export const EVENT_REGISTRATION_STATUSES = [
  "pending",
  "confirmed",
  "waitlisted",
  "declined",
  "cancelled",
  "legacy_unknown",
] as const satisfies readonly EventParticipationStatus[];

/** Registrations still in play; readiness is measured over these. */
export const ACTIVE_EVENT_REGISTRATION_STATUSES = [
  "pending",
  "confirmed",
  "waitlisted",
] as const satisfies readonly EventParticipationStatus[];

const ACTIVE = new Set<EventParticipationStatus>(ACTIVE_EVENT_REGISTRATION_STATUSES);

export interface EventDashboardScope {
  orgId: string;
  eventId: string;
}

/** Both keys of a participation's event: never filter event rows by event id alone. */
export function eventParticipationScope({ orgId, eventId }: EventDashboardScope): SQL {
  return and(eq(eventParticipations.orgId, orgId), eq(eventParticipations.eventId, eventId)) as SQL;
}

export interface EventRosterPrep {
  applicable: number;
  completed: number;
  missing: { id: string; title: string }[];
}

export interface EventRosterEntry {
  participationId: string;
  profileId: string;
  name: string | null;
  email: string | null;
  status: EventParticipationStatus;
  attendanceResponse: string | null;
  /** Required preparation; NULL for registrations outside the active population. */
  prep: EventRosterPrep | null;
  ready: boolean | null;
  /** Active, non-waitlisted shift signups for this event. */
  activeShiftCount: number;
}

export const ROSTER_STATUS_FILTERS = ["active", "all", ...EVENT_REGISTRATION_STATUSES] as const;
export const ROSTER_PREP_FILTERS = ["all", "ready", "missing"] as const;
export const ROSTER_SHIFT_FILTERS = ["all", "none", "some"] as const;

const rosterFilterSchema = z.object({
  status: z.enum(ROSTER_STATUS_FILTERS).catch("active"),
  prep: z.enum(ROSTER_PREP_FILTERS).catch("all"),
  shift: z.enum(ROSTER_SHIFT_FILTERS).catch("all"),
});

export type EventRosterFilter = z.infer<typeof rosterFilterSchema>;

export const DEFAULT_EVENT_ROSTER_FILTER: EventRosterFilter = { status: "active", prep: "all", shift: "all" };

function firstValue(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

/** Parse roster search params; an unknown value falls back to that filter's default. */
export function parseEventRosterFilter(params: Record<string, unknown>): EventRosterFilter {
  return rosterFilterSchema.parse({
    status: firstValue(params.status),
    prep: firstValue(params.prep),
    shift: firstValue(params.shift),
  });
}

/** Whether one entry is in the roster a filter selects. Summary counts use the same predicate. */
export function matchesEventRosterFilter(entry: EventRosterEntry, filter: EventRosterFilter): boolean {
  if (filter.status === "active" && !ACTIVE.has(entry.status)) return false;
  if (filter.status !== "active" && filter.status !== "all" && entry.status !== filter.status) return false;
  if (filter.prep === "ready" && entry.ready !== true) return false;
  if (filter.prep === "missing" && entry.ready !== false) return false;
  if (filter.shift === "none" && entry.activeShiftCount > 0) return false;
  if (filter.shift === "some" && entry.activeShiftCount === 0) return false;
  return true;
}

export function filterEventRoster(
  entries: readonly EventRosterEntry[],
  filter: Partial<EventRosterFilter>,
): EventRosterEntry[] {
  const full = { ...DEFAULT_EVENT_ROSTER_FILTER, ...filter };
  return entries.filter((entry) => matchesEventRosterFilter(entry, full));
}

export interface EventRosterSummary {
  registrations: {
    total: number;
    active: number;
    byStatus: Record<EventParticipationStatus, number>;
  };
  readiness: {
    /** Active registrations, the readiness population. */
    population: number;
    requiredItems: number;
    /** No required item exists, so every active registration is trivially ready. */
    noRequiredItems: boolean;
    ready: number;
    missing: number;
  };
  staffing: {
    confirmed: number;
    confirmedWithoutShift: number;
  };
}

/** Headline counts, each equal to the length of its drilldown's filtered roster. */
export function summarizeEventRoster(entries: readonly EventRosterEntry[], requiredItems: number): EventRosterSummary {
  const count = (filter: Partial<EventRosterFilter>) => filterEventRoster(entries, filter).length;
  const byStatus = Object.fromEntries(
    EVENT_REGISTRATION_STATUSES.map((status) => [status, count({ status })]),
  ) as Record<EventParticipationStatus, number>;
  const population = count({ status: "active" });
  return {
    registrations: { total: count({ status: "all" }), active: population, byStatus },
    readiness: {
      population,
      requiredItems,
      noRequiredItems: requiredItems === 0,
      ready: count({ status: "active", prep: "ready" }),
      missing: count({ status: "active", prep: "missing" }),
    },
    staffing: {
      confirmed: byStatus.confirmed,
      confirmedWithoutShift: count({ status: "confirmed", shift: "none" }),
    },
  };
}

export interface EventDashboardEvent {
  id: string;
  name: string;
  status: string;
  startDate: string | null;
  endDate: string | null;
  timezone: string | null;
}

async function loadDashboardEvent({ orgId, eventId }: EventDashboardScope): Promise<EventDashboardEvent> {
  const [event] = await dbAdmin
    .select({
      id: events.id,
      name: events.name,
      status: events.status,
      startDate: events.startDate,
      endDate: events.endDate,
      timezone: events.timezone,
    })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId)))
    .limit(1);
  if (!event) throw new NotFoundError("Event", eventId);
  return event;
}

function loadParticipants(scope: EventDashboardScope) {
  return dbAdmin
    .select({
      participationId: eventParticipations.id,
      profileId: eventParticipations.profileId,
      name: profiles.name,
      email: profiles.email,
      status: eventParticipations.status,
      attendanceResponse: eventParticipations.attendanceResponse,
    })
    .from(eventParticipations)
    .innerJoin(profiles, and(eq(profiles.orgId, scope.orgId), eq(profiles.id, eventParticipations.profileId)))
    .where(eventParticipationScope(scope))
    .orderBy(asc(profiles.name), asc(eventParticipations.id));
}

/** Active, non-waitlisted signups per profile, joining legacy null-event signups by parent shift. */
async function loadActiveShiftCounts({ orgId, eventId }: EventDashboardScope): Promise<Map<string, number>> {
  const rows = await dbAdmin
    .select({ profileId: shiftSignups.userId, count: sql<number>`count(*)::int`.mapWith(Number) })
    .from(shiftSignups)
    .innerJoin(
      shifts,
      and(
        eq(shifts.orgId, orgId),
        eq(shifts.id, shiftSignups.shiftId),
        or(eq(shiftSignups.eventId, shifts.eventId), isNull(shiftSignups.eventId)),
      ),
    )
    .where(
      and(
        eq(shiftSignups.orgId, orgId),
        eq(shifts.eventId, eventId),
        isNull(shiftSignups.canceledAt),
        isNull(shiftSignups.waitlistedAt),
      ),
    )
    .groupBy(shiftSignups.userId);
  return new Map(rows.map((row) => [row.profileId, row.count]));
}

function groupByProfile(completions: readonly EventRequirementCompletion[]): Map<string, EventRequirementCompletion[]> {
  const grouped = new Map<string, EventRequirementCompletion[]>();
  for (const completion of completions) {
    grouped.set(completion.profileId, [...(grouped.get(completion.profileId) ?? []), completion]);
  }
  return grouped;
}

export interface EventRosterData {
  entries: EventRosterEntry[];
  requiredItems: number;
}

/** Every registration of one event, with required preparation for the active population. */
export async function loadEventRosterEntries(
  scope: EventDashboardScope,
  event: Pick<EventDashboardEvent, "startDate">,
): Promise<EventRosterData> {
  const { orgId, eventId } = scope;
  const [participants, requirements, completions, shiftCounts] = await Promise.all([
    loadParticipants(scope),
    listRequiredEventRequirements(orgId, eventId),
    listEventRequirementCompletions(orgId, eventId),
    loadActiveShiftCounts(scope),
  ]);
  // Prior attendance only matters for first-timer-only requirements.
  const priorAttendees = requirements.some((requirement) => requirement.firstTimerOnly)
    ? await listProfilesWithPriorAttendance({
        orgId,
        startDate: event.startDate,
        comparisonYear: await loadEventComparisonYear(orgId, eventId, event.startDate),
      })
    : new Set<string>();
  const completionsByProfile = groupByProfile(completions);

  const entries = participants.map((participant): EventRosterEntry => {
    const activeShiftCount = shiftCounts.get(participant.profileId) ?? 0;
    if (!ACTIVE.has(participant.status)) return { ...participant, prep: null, ready: null, activeShiftCount };
    const items = resolveMemberEventRequirements(
      requirements,
      completionsByProfile.get(participant.profileId) ?? [],
      priorAttendees.has(participant.profileId),
    );
    const missing = items.filter((item) => !item.completed).map(({ id, title }) => ({ id, title }));
    return {
      ...participant,
      prep: { applicable: items.length, completed: items.length - missing.length, missing },
      ready: missing.length === 0,
      activeShiftCount,
    };
  });
  return { entries, requiredItems: requirements.length };
}

export interface EventDashboardSummary extends EventRosterSummary {
  event: EventDashboardEvent;
  coverage: EventShiftCoverageSummary;
}

/** Headline counts for one event's overview. Throws NotFoundError for an unknown or foreign event. */
export async function getEventDashboardSummary(
  scope: EventDashboardScope,
  now = new Date(),
): Promise<EventDashboardSummary> {
  const event = await loadDashboardEvent(scope);
  const [roster, coverage] = await Promise.all([
    loadEventRosterEntries(scope, event),
    loadEventShiftCoverage(scope, event.timezone, now),
  ]);
  return {
    event,
    ...summarizeEventRoster(roster.entries, roster.requiredItems),
    coverage: summarizeEventShiftCoverage(coverage),
  };
}

export interface EventDashboardRoster {
  event: EventDashboardEvent;
  filter: EventRosterFilter;
  entries: EventRosterEntry[];
  /** Registrations of the event before filtering, for "Showing N of M". */
  total: number;
  requiredItems: number;
}

/** One event's roster narrowed by a drilldown filter. Throws NotFoundError for an unknown or foreign event. */
export async function listEventDashboardRoster(
  scope: EventDashboardScope,
  filter: EventRosterFilter,
): Promise<EventDashboardRoster> {
  const event = await loadDashboardEvent(scope);
  const roster = await loadEventRosterEntries(scope, event);
  return {
    event,
    filter,
    entries: filterEventRoster(roster.entries, filter),
    total: roster.entries.length,
    requiredItems: roster.requiredItems,
  };
}

/** One event's shift coverage rows. Throws NotFoundError for an unknown or foreign event. */
export async function listEventDashboardCoverage(
  scope: EventDashboardScope,
  now = new Date(),
): Promise<{ event: EventDashboardEvent; rows: EventShiftCoverageRow[] }> {
  const event = await loadDashboardEvent(scope);
  return { event, rows: await loadEventShiftCoverage(scope, event.timezone, now) };
}
