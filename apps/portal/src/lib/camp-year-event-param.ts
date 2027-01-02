import type { YearEventSync } from "@playa-os/portal-data/settings/camp-year-event-sync";
import type { NextYearActivationBlocker } from "@playa-os/portal-data/settings/camp-year-lifecycle";
import { z } from "zod";

import { type CampYearEventOutcome, campYearOutcomeNotice } from "./camp-year-event-notice";

/**
 * A camp-year lifecycle action's event outcomes, carried in the URL so the notice survives the
 * action's revalidation and the navigation after it (playa-0i3qp.11.5.6). The buttons that run the
 * action unmount once the page re-renders, so the notice cannot live in their state.
 *
 * The value is untrusted. It is parsed strictly, and a malformed value yields no outcomes. No text
 * from the URL is ever rendered: the year and event id only fill our own message and link
 * templates, and the blocker is only a lookup key into fixed messages (an unknown one falls back to
 * a generic line). Keep it that way.
 */
export const CAMP_YEAR_EVENT_PARAM = "campYearEvent";

const NONE = "-";
const MAX_OUTCOMES = 4;

/** Repeated here because the lifecycle module is server-only; the type keeps the two in step. */
const ACTIVATION_BLOCKERS = {
  another_year_active: "another_year_active",
  later_year_finalized: "later_year_finalized",
  import_unverified: "import_unverified",
  event_archived: "event_archived",
  event_unresolved: "event_unresolved",
} as const satisfies Record<NextYearActivationBlocker, NextYearActivationBlocker>;

const outcomeSchema = z
  .tuple([
    z.string().regex(/^\d{4}$/),
    z.enum(["minted", "adopted", "ambiguous", "blocked"]),
    z.enum(["published", "needs_dates", NONE]),
    z.string().regex(/^(?:[a-z][a-z_]{0,79}|-)$/),
    z.union([z.string().uuid(), z.literal(NONE)]),
    // Written only for a year left in planning.
    z.enum(ACTIVATION_BLOCKERS).optional(),
  ])
  .transform(
    ([year, link, publication, blocker, eventId, activationBlocker]): CampYearEventOutcome => ({
      year: Number(year),
      event: {
        link,
        publication: publication === NONE ? null : publication,
        blocker: blocker === NONE ? null : blocker,
        eventId: eventId === NONE ? null : eventId,
      },
      ...(activationBlocker && { activationBlocker }),
    }),
  );

function encodeOutcome(
  year: number,
  event: YearEventSync,
  activationBlocker: NextYearActivationBlocker | null | undefined,
): string {
  const parts = [year, event.link, event.publication ?? NONE, event.blocker ?? NONE, event.eventId ?? NONE];
  return (activationBlocker ? [...parts, activationBlocker] : parts).join(".");
}

/** The param value for the outcomes that produce a notice, or null when none does. */
export function encodeCampYearEventOutcomes(outcomes: readonly CampYearEventOutcome[]): string | null {
  const shown = outcomes.flatMap((outcome) =>
    outcome.event && campYearOutcomeNotice(outcome)
      ? [encodeOutcome(outcome.year, outcome.event, outcome.activationBlocker)]
      : [],
  );
  return shown.length > 0 ? shown.join(",") : null;
}

/** Parse the param strictly: any malformed part yields no outcomes at all. */
export function parseCampYearEventParam(value: string | null | undefined): CampYearEventOutcome[] {
  if (!value) return [];
  const parts = value.split(",");
  if (parts.length > MAX_OUTCOMES) return [];
  const outcomes: CampYearEventOutcome[] = [];
  for (const part of parts) {
    const parsed = outcomeSchema.safeParse(part.split("."));
    if (!parsed.success) return [];
    outcomes.push(parsed.data);
  }
  return outcomes;
}

/** `pathname` with the outcomes' notices in its query, or `pathname` alone when there are none. */
export function withCampYearEventParam(pathname: string, outcomes: readonly CampYearEventOutcome[]): string {
  const value = encodeCampYearEventOutcomes(outcomes);
  if (!value) return pathname;
  return `${pathname}?${new URLSearchParams({ [CAMP_YEAR_EVENT_PARAM]: value }).toString()}`;
}
