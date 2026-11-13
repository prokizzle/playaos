import type { EventSummary } from "@playaos/api-client";
import { z } from "zod";

import { ValidationError } from "@/lib/errors/errors";

import { type EventSelectionScope, MAX_YEAR, MIN_YEAR } from "./event-selection";
import { getEventSelection } from "./event-selection-server";
import { loadForEventSelection, type MemberShellLoad } from "./member-shell-scope";
import { STALE_SCOPE_MESSAGE } from "./onboarding-rendered-scope";

/**
 * A member page's read for the request's selected event, the one the shell renders (#2509 review
 * round 5). The same rules as the shell: an invalid or hidden linked event is 404, a refused
 * remembered one falls back to the default scope, and a year with several events is a pick, which
 * the page shows as the reload notice rather than the error boundary. Without a selection `load`
 * gets `undefined`, and the page reads exactly what it read before event selection existed.
 */
export function loadInSelectedScope<T>(
  domains: { memberPortal: { listPublishedEvents(): Promise<EventSummary[]> } },
  load: (scope: EventSelectionScope | undefined) => Promise<T>,
): Promise<MemberShellLoad<T>> {
  return getEventSelection().then((selection) =>
    loadForEventSelection(selection, load, () => domains.memberPortal.listPublishedEvents()),
  );
}

const pageScopeSchema = z
  .object({
    eventId: z.uuid(),
    year: z.number().int().min(MIN_YEAR).max(MAX_YEAR).optional(),
  })
  .strict();

/**
 * The scope a page rendered for, as its server actions receive it. The page binds it into each
 * action (`action.bind(null, scope)`), so a write lands in the event the page showed, never in
 * whatever the cookie says by the time the member submits. The API still checks the pair against
 * the row it writes. `undefined` is the configured-year shell, which writes as it always did.
 */
export function parsePageScope(value: unknown): EventSelectionScope | undefined {
  if (value === undefined || value === null) return undefined;
  const parsed = pageScopeSchema.safeParse(value);
  if (!parsed.success) throw new ValidationError(STALE_SCOPE_MESSAGE);
  return parsed.data;
}

const renderedYearSchema = z.number().int().min(MIN_YEAR).max(MAX_YEAR);

/**
 * The camp year a year-granular page rendered for (the pack organizer, playa-0i3qp.11.140), as its
 * server actions receive it bound by the page. It arrives from the client, so it is re-checked here;
 * anything else is a stale or forged page and the write is refused.
 */
export function parseRenderedYear(value: unknown): number {
  const parsed = renderedYearSchema.safeParse(value);
  if (!parsed.success) throw new ValidationError(STALE_SCOPE_MESSAGE);
  return parsed.data;
}

const checklistScopeSchema = z.union([
  z.object({ year: z.number().int().min(MIN_YEAR).max(MAX_YEAR) }).strict(),
  pageScopeSchema,
]);

/**
 * The scope a checklist page read with: the configured year without a selection, else the selection
 * exactly as the shell holds it, its own year only when it has one (#2509 review, r4560678056). A
 * selection never gets a substituted year: an event of another year would then be refused.
 */
export type ChecklistScope = z.infer<typeof checklistScopeSchema>;

/** As `parsePageScope`, for the checklist, whose no-selection scope is a year (#2509 review round 5). */
export function parseChecklistScope(value: unknown): ChecklistScope {
  const parsed = checklistScopeSchema.safeParse(value);
  if (!parsed.success) throw new ValidationError(STALE_SCOPE_MESSAGE);
  return parsed.data;
}

/**
 * `portalPath` in `scope`, for a page that links out to the PlayaOS portal (#2509 review round 5). The
 * portal's rule (#2515): one `eventId` beats any `year`, so the event goes alone, as the portal's own
 * `urlEventSelectionQuery` writes it. The portal reads no year for a selected event
 * (`readRequestEventSelection` forwards only the id) and takes the event's year from its dates or
 * legacy camp year, so an undated, unmapped event shows the portal's "set its dates" notice with or
 * without a year in the link (#2509 review: checked, not sent). Without a scope the path is unchanged
 * and the portal resolves its configured camp year.
 *
 * `scope` must be the one `loadInSelectedScope` returned, never the raw selection (#2509 review,
 * r4561183856): a remembered pair the API refused falls back to the default scope there, and its
 * event alone could be valid in the portal, opening a different event than the shell recovered to.
 */
export function portalPathForScope(portalPath: string, scope: EventSelectionScope | undefined): string {
  return scope ? `${portalPath}?${new URLSearchParams({ eventId: scope.eventId })}` : portalPath;
}

/**
 * The camp year the server resolves for a validated scope: the member bootstrap's, read with the scope
 * whole, its year included when the pair has one (#2522 review, r4563980171, r4563980212). A page and
 * its save guard both take the year from here, so they cannot disagree. The pair's own year is never
 * the answer: an event can start in one year and be stored under another camp year, and an undated
 * event with no mapping resolves only with the year it was linked with.
 */
export async function serverYearForScope(
  domains: { memberPortal: { getOnboarding(scope?: EventSelectionScope): Promise<{ year: number }> } },
  scope: EventSelectionScope,
): Promise<number> {
  return (await domains.memberPortal.getOnboarding(scope)).year;
}
