import { getEventCampYear } from "@playa-os/portal-data/org/event-scope";
import type { ResolvedReadScope } from "@playa-os/portal-data/org/resolved-read-scope";

import { resolveMemberYearedEventScope } from "../../../lib/event-scope";
import type { MemberContext } from "../../../middleware/member-auth";
import { isActiveAdminMember } from "../../../middleware/member-auth";

/**
 * The resolved scope a member self-read is for (ADR-132): an explicit `eventId`, an unambiguous
 * `year`, else the configured active camp year, never the clock. An event's year is its storage camp
 * year (mapping first, then start year), the portal's rule, even when the request sends a `year`: the
 * member's year-keyed reads (its reusable event-less documents) must match the bulk readiness gate.
 * Drafts are admin-only (ADR-128, playa-0i3qp.11.126): for anyone but an active admin, a draft
 * `eventId` is 404 and a year leaves its drafts out (resolveMemberYearedEventScope).
 * Throws the shared scope errors:
 * 404 unknown or hidden event, 400 year/event mismatch or no camp year configured, 409 EVENT_REQUIRED.
 */
export async function memberReadScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  member: MemberContext,
): Promise<ResolvedReadScope> {
  const scope = await resolveMemberYearedEventScope(orgId, params, isActiveAdminMember(member));
  if (scope.kind === "annual") return { kind: "annual", year: scope.year };
  // The event's storage camp year (getEventCampYear): its legacy camp-year mapping, else its start
  // year, even over a requested `year`. eventMatchesYear accepts both 2026 and 2027 for an event
  // mapped to 2026 that starts in 2027, and `year=2027` must not drop 2026's reusable waiver, which
  // the bulk readiness gate still requires (Copilot #2476). Without a requested year scope.year is
  // already that camp year, also on the configured-active-year default (resolveYearedEventScope,
  // #2487 review). Only an undated, unmapped event keeps the requested year. The general rule is
  // playa-0i3qp.11.112.
  const year = params.year === undefined ? scope.year : ((await getEventCampYear(orgId, scope.event)) ?? scope.year);
  return { kind: "event", eventId: scope.event.id, year };
}

/** The `eventId` a self-read answered for, or null on the annual path. */
export function scopeEventId(scope: ResolvedReadScope): string | null {
  return scope.kind === "event" ? scope.eventId : null;
}
