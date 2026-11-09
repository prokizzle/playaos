import type { EventAccessActor } from "@playa-os/portal-auth";
import type { MemberDuesScope } from "@playa-os/portal-data/dues/select-member-tier";
import { ForbiddenError } from "@playa-os/portal-infra/errors";

import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";

/**
 * Resolve the dues scope a member page rendered from the token it bound,
 * `eventScopeToken(scope)`: an event id or `annual:<year>`. Shared by the pay-dues tier save
 * and the commitments save.
 *
 * The token is re-authorized with resolveRenderedEventScope. The request's event selection is
 * never read (ADR-129), so another tab picking an event does not reject a valid annual form.
 * The year is the one the form rendered (ADR-132): the event's comparison year, or the annual
 * year while it is still the configured camp year. The server clock is never read.
 *
 * Returns null when the scope is stale: a camp year that changed since render, a year that now has
 * an event, an event the member can no longer use, or a malformed token. Unexpected failures throw.
 */
export async function resolveSubmittedDuesScope(
  actor: EventAccessActor,
  token: string,
): Promise<MemberDuesScope | null> {
  try {
    const rendered = await resolveRenderedEventScope(actor, token, "read_member_event", {
      ...MEMBER_EVENT_OPTIONS,
      access: "write",
    });
    return rendered.kind === "event" ? { year: rendered.year, eventId: rendered.event.id } : { year: rendered.year };
  } catch (error) {
    // A stale or tampered scope is an expected user-driven rejection, not an operational error.
    if (error instanceof ForbiddenError) return null;
    throw error;
  }
}
