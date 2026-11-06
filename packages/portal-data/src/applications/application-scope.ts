/**
 * Which event an application belongs to (ADR-132). Every application writer and the admin list use
 * this, so a new application lands in the same scope that event-resolved reads and capacity count:
 *
 * - the year is the org's configured active camp year, never the server clock
 * - a year with one event: that event (event_id set)
 * - a year with no event: the annual path (event_id NULL)
 * - a year with several events: the caller must name one (event_required); never pick one
 * - an eventId that is not one of the org's events in that year: event_not_found
 *
 * Applicant-facing adapters (embed submit, portal member route) then apply
 * `restrictApplicationScopeForApplicant`: drafts are admin-only and archived events are read-only
 * for participants (ADR-128). Admin callers use the resolution as is.
 */

import type { YearEventCandidate } from "@playa-os/db";
import { applications } from "@playa-os/db/schema";
import { and, eq, isNull, type SQL } from "drizzle-orm";

import { resolveEventScope } from "../org/event-scope";
import { getActiveYear } from "../queries/active-year";

export interface ResolvedApplicationScope {
  year: number;
  /** null on the annual path: the year has no event. */
  eventId: string | null;
}

export type ApplicationScopeResolution =
  /** `eventStatus` is the event's lifecycle status (ADR-128); null on the annual path. */
  | ({ status: "resolved"; eventStatus: string | null } & ResolvedApplicationScope)
  | { status: "no_active_year" }
  | { status: "event_required"; year: number; candidates: YearEventCandidate[] }
  /** `eventId` is absent when a year's only candidates are events the caller may not see. */
  | { status: "event_not_found"; eventId?: string };

/** The applicant view adds the archived outcome: readable, but not writable (ADR-128). */
export type ApplicantScopeResolution = ApplicationScopeResolution | { status: "event_read_only"; eventId: string };

export async function resolveApplicationScope(orgId: string, eventId?: string): Promise<ApplicationScopeResolution> {
  const active = await getActiveYear(orgId);
  if (!active) return { status: "no_active_year" };
  const year = active.year;

  const resolution = await resolveEventScope({ orgId, year, eventId });
  switch (resolution.status) {
    case "event":
      return { status: "resolved", year, eventId: resolution.event.id, eventStatus: resolution.event.status };
    case "annual":
      return { status: "resolved", year, eventId: null, eventStatus: null };
    case "event_required":
      return { status: "event_required", year, candidates: resolution.candidates };
    case "event_not_found":
      return { status: "event_not_found", eventId: resolution.eventId };
    case "year_mismatch":
      // An event of another year is not one an applicant can apply to now.
      return { status: "event_not_found", eventId: resolution.eventId };
    case "invalid_year":
    case "scope_required":
      throw new Error(`Active camp year ${year} produced an unexpected event scope: ${resolution.status}`);
    default: {
      const unexpected: never = resolution;
      throw new Error(`Unexpected event scope resolution: ${JSON.stringify(unexpected)}`);
    }
  }
}

/** Event statuses an applicant may read (ADR-128): published, and archived read-only. */
const APPLICANT_READABLE_EVENT_STATUSES: ReadonlySet<string> = new Set(["published", "archived"]);

/**
 * The resolution an applicant may act on (ADR-128, ADR-132). A draft is answered like a foreign
 * event (event_not_found), so its existence is not confirmed. An archived event is readable but a
 * `write` gets event_read_only. An ambiguous year lists only published candidates, is
 * event_not_found when none remain, and stays event_required even when one remains: the
 * caller must still name the event, never have one picked for it.
 */
export function restrictApplicationScopeForApplicant(
  resolution: ApplicationScopeResolution,
  access: "read" | "write",
): ApplicantScopeResolution {
  if (resolution.status === "resolved" && resolution.eventId && resolution.eventStatus !== "published") {
    if (!APPLICANT_READABLE_EVENT_STATUSES.has(resolution.eventStatus ?? "")) {
      return { status: "event_not_found", eventId: resolution.eventId };
    }
    if (access === "write") return { status: "event_read_only", eventId: resolution.eventId };
  }
  if (resolution.status === "event_required") {
    const published = resolution.candidates.filter((candidate) => candidate.status === "published");
    if (published.length === 0) return { status: "event_not_found" };
    return { ...resolution, candidates: published };
  }
  return resolution;
}

/**
 * The applications in a resolved scope: the event's, or the year's annual (`event_id IS NULL`) rows.
 * Add `eq(applications.userId, …)` for one applicant's row.
 */
export function applicationScopeCondition(orgId: string, scope: ResolvedApplicationScope): SQL {
  return scope.eventId
    ? (and(eq(applications.orgId, orgId), eq(applications.eventId, scope.eventId)) as SQL)
    : (and(eq(applications.orgId, orgId), eq(applications.year, scope.year), isNull(applications.eventId)) as SQL);
}
