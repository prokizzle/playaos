import { type EventAccessActor, resolveEventContextSelection } from "@playa-os/portal-auth";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

/** Scope token for the annual (legacy year) dues path. */
export const ANNUAL_DUES_SCOPE = "annual";

type ResolvedEvent = NonNullable<Awaited<ReturnType<typeof resolveEventContextSelection>>>;

export type AuthorizedDuesScope = { kind: "annual" } | { kind: "event"; event: ResolvedEvent };

/** The token a page binds into a dues/commitment save for the scope it rendered. */
export function duesScopeToken(eventId: string | null | undefined): string {
  return eventId ?? ANNUAL_DUES_SCOPE;
}

/**
 * Re-authorize the scope a form was rendered for (ADR-129).
 *
 * Saves must not read the event preference cookie at submit time. Another tab can
 * change it between render and submit. Instead the page binds the rendered scope
 * into the action, and the action calls this. The token is client-supplied, so
 * it gets the same tenant, lifecycle and participation check as the event
 * context: a member's own published event, or the explicit annual scope.
 * Anything else throws ForbiddenError.
 */
export async function authorizeSubmittedDuesScope(
  actor: EventAccessActor,
  submitted: unknown,
): Promise<AuthorizedDuesScope> {
  if (submitted === ANNUAL_DUES_SCOPE) return { kind: "annual" };
  if (typeof submitted !== "string" || submitted.length === 0) {
    throw new ForbiddenError("Missing dues scope");
  }
  const event = await resolveEventContextSelection(actor, { eventId: submitted, source: "url" }, "read_member_event");
  if (!event || event.status !== "published") {
    throw new ForbiddenError("This event is not available for dues selection");
  }
  return { kind: "event", event };
}
