import { type EventAccessActor, resolveEventContextAccess } from "@playa-os/portal-auth";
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

/** Why `resolveSubmittedDuesScope` refused a token, for a form that reports the reason. */
export type RefusedDuesScope = "read_only" | "not_participant" | "stale";

/**
 * Classify a token `resolveSubmittedDuesScope` returned null for (#2354 review). Member access
 * admits only a published event with the member's visible participation, so an archived event and
 * a declined or missing participation are refused there, before a writer could report them. This
 * reruns the same tenant-scoped access resolution to name the reason: an archived event is
 * read-only, a published event the member does not take part in is `not_participant`. Anything else
 * (an annual token, an unknown or draft event, an undated one) stays `stale`. It never grants
 * access: it runs only after the scope was refused, and the save still writes nothing.
 */
export async function explainRefusedDuesScope(actor: EventAccessActor, token: unknown): Promise<RefusedDuesScope> {
  // A server action's argument is client input whatever its declared type: a non-string is no scope.
  if (typeof token !== "string" || token.startsWith("annual:")) return "stale";
  const access = await resolveEventContextAccess(actor, { eventId: token, source: "url" }, "read_member_event");
  if (access.status !== "denied") return "stale";
  if (access.eventStatus === "archived") return "read_only";
  return access.eventStatus === "published" ? "not_participant" : "stale";
}
