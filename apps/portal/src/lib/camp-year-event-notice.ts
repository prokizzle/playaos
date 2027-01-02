import type { YearEventSync } from "@playa-os/portal-data/settings/camp-year-event-sync";
import type { NextYearActivationBlocker } from "@playa-os/portal-data/settings/camp-year-lifecycle";

/** A camp year a lifecycle action changed, and how its main event came out (playa-0i3qp.11.5.6). */
export interface CampYearEventOutcome {
  year: number;
  event: YearEventSync | null;
  /** Set when a close or begin started this year but had to leave it in planning. */
  activationBlocker?: NextYearActivationBlocker | null;
}

/** What an admin is told about a camp year's main event after a lifecycle action. */
export interface CampYearEventNotice {
  tone: "info" | "warning";
  message: string;
  href: string;
  linkLabel: string;
  /** The year to offer "Re-check event link" for: set on every warning, whose mapping is unresolved. */
  recheckYear: number | null;
}

const EVENTS_HREF = "/admin/events";

/** Readable reasons for the lifecycle's blocking codes; unknown codes fall back to a generic line. */
const BLOCKER_MESSAGES: Record<string, string> = {
  camp_year_event_archived: "the year's event is archived",
  camp_year_event_mapped_to_other_year: "the year's only event already belongs to another camp year",
  deterministic_event_id_collision: "the event id it would create is already taken",
  canonical_event_slug_collision: "an event already uses the slug it would create",
  rollover_source_event_mapping_missing: "the previous year has no linked event to roll over from",
  rollover_source_year_matches_target_year: "the previous year is linked to the same event",
  rollover_source_conflicts_with_existing_event_predecessor: "the event already rolls over from a different event",
};

function eventHref(eventId: string): string {
  return `${EVENTS_HREF}/${eventId}/edit`;
}

/**
 * The notice for one camp year's event outcome, or null when there is nothing to say. Problems
 * first: a blocked or ambiguous link, then an active year whose event lacks dates, then a new or
 * adopted link.
 */
export function campYearEventNotice(year: number, event: YearEventSync | null): CampYearEventNotice | null {
  if (!event) return null;
  if (event.link === "ambiguous") {
    return {
      tone: "warning",
      message: `Several events fall in ${year}, so none was linked to the camp year. Keep one event for ${year}.`,
      href: EVENTS_HREF,
      linkLabel: "Review events",
      recheckYear: year,
    };
  }
  if (event.link === "blocked" || !event.eventId) {
    const reason = (event.blocker && BLOCKER_MESSAGES[event.blocker]) ?? "its event could not be linked";
    return {
      tone: "warning",
      message: `${year} has no linked event: ${reason}.`,
      href: EVENTS_HREF,
      linkLabel: "Review events",
      recheckYear: year,
    };
  }
  if (event.publication === "needs_dates") {
    return {
      tone: "warning",
      message: `The ${year} event stays a draft until it has start and end dates and a timezone.`,
      href: eventHref(event.eventId),
      linkLabel: "Add dates",
      recheckYear: year,
    };
  }
  if (event.blocker) {
    const reason = BLOCKER_MESSAGES[event.blocker] ?? "part of its setup needs attention";
    return {
      tone: "warning",
      message: `The ${year} event is linked, but ${reason}.`,
      href: eventHref(event.eventId),
      linkLabel: "Open event settings",
      recheckYear: year,
    };
  }
  // Status-neutral: a finalize mints the year's event and archives it in the same transition.
  const message =
    event.link === "minted" ? `Created an event for ${year}.` : `${year} is linked to its existing event.`;
  return { tone: "info", message, href: eventHref(event.eventId), linkLabel: "Open event settings", recheckYear: null };
}

/** Why a started year stayed in planning, when the event notice does not already say it. */
const NOT_ACTIVE_REASONS: Partial<Record<NextYearActivationBlocker, string>> = {
  another_year_active: "another camp year is active. Close that year, then make this one active.",
  later_year_finalized: "a later camp year is already finalized. Make this one active yourself if you need it.",
  import_unverified:
    "it was imported and is not verified yet. Ask a platform admin to verify it, or make the year active yourself.",
  event_archived: "its event is archived and stays read-only. You can still make the year active yourself.",
};

/**
 * The notice for one year an action changed. A year left in planning says so first, then why: the
 * event's own warning when the event is the cause.
 */
export function campYearOutcomeNotice({
  year,
  event,
  activationBlocker,
}: CampYearEventOutcome): CampYearEventNotice | null {
  const notice = campYearEventNotice(year, event);
  if (!activationBlocker) return notice;
  const reason = NOT_ACTIVE_REASONS[activationBlocker];
  if (!reason && notice) return { ...notice, message: `${year} is still in planning. ${notice.message}` };
  return {
    tone: "warning",
    message: `${year} is still in planning: ${reason ?? "its event needs attention."}`,
    href: "/admin/settings/years",
    linkLabel: "Open Camp Years",
    recheckYear: null,
  };
}

/** Notices for every year an action changed, in order. */
export function campYearEventNotices(outcomes: readonly CampYearEventOutcome[]): CampYearEventNotice[] {
  return outcomes.flatMap((outcome) => {
    const notice = campYearOutcomeNotice(outcome);
    return notice ? [notice] : [];
  });
}
