import { headers } from "next/headers";
import { notFound } from "next/navigation";

import {
  type EventAccessActor,
  type EventAccessOperation,
  type EventContextSource,
  resolveEventContextSelection,
} from "@playa-os/portal-auth";
import { ForbiddenError } from "@playa-os/portal-infra/errors";

type ResolvedEvent = NonNullable<Awaited<ReturnType<typeof resolveEventContextSelection>>>;

interface RequestEventContextOptions {
  allowEvent?: (event: ResolvedEvent) => boolean;
}

/** How the admin shell revalidates the selected event: full admins manage it, sub-role admins read it. */
export function adminEventOperation(role: EventAccessActor["role"]): EventAccessOperation {
  return role === "admin" || role === "super_admin" ? "manage" : "read_description";
}

/** The member shell only offers published events. */
export const MEMBER_EVENT_OPTIONS: RequestEventContextOptions = {
  allowEvent: (event) => event.status === "published",
};

/**
 * The selected event forwarded by portal middleware, revalidated for this actor and operation.
 * `not_found` means an explicit `?eventId=` the actor cannot use; an unusable remembered
 * preference is treated as no selection so it never blocks unrelated pages.
 */
export type RequestEventSelection =
  | { status: "none" }
  | { status: "selected"; event: ResolvedEvent }
  | { status: "not_found" };

/** Read and revalidate the request's selected event without deciding how a miss is reported. */
export async function readRequestEventSelection(
  actor: EventAccessActor,
  operation: EventAccessOperation,
  options: RequestEventContextOptions = {},
): Promise<RequestEventSelection> {
  const requestHeaders = await headers();
  const eventId = requestHeaders.get("x-playaos-event-id");
  if (!eventId) return { status: "none" };

  const source = requestHeaders.get("x-playaos-event-context-source");
  const contextSource: EventContextSource = source === "preference" ? "preference" : "url";
  const event = await resolveEventContextSelection(actor, { eventId, source: contextSource }, operation);
  const selectedEvent = event && (!options.allowEvent || options.allowEvent(event)) ? event : undefined;
  if (selectedEvent) return { status: "selected", event: selectedEvent };
  return contextSource === "url" ? { status: "not_found" } : { status: "none" };
}

/** Read and revalidate the event navigation preference forwarded by portal middleware. */
export async function getRequestEventContext(
  actor: EventAccessActor,
  operation: EventAccessOperation,
  options: RequestEventContextOptions = {},
) {
  const selection = await readRequestEventSelection(actor, operation, options);
  if (selection.status === "not_found") notFound();
  return selection.status === "selected" ? selection.event : undefined;
}

/**
 * Reauthorize the event a member form was rendered for. Writes must not reread the shared
 * event-preference cookie: another tab may have switched events since the form rendered.
 * A missing rendered event stays a no-event write.
 *
 * TODO(playa-0i3qp.11.6): fold into the portal-data submitted-event scope helper from #2235
 * once it lands, so member writes share one rendered-event authorization path.
 */
export async function resolveRenderedEvent(
  actor: EventAccessActor,
  renderedEventId: string | null | undefined,
  operation: EventAccessOperation,
) {
  if (!renderedEventId) return undefined;
  const event = await resolveEventContextSelection(actor, { eventId: renderedEventId, source: "url" }, operation);
  if (event?.status !== "published") throw new ForbiddenError("Event is not editable");
  return event;
}

/**
 * Admin counterpart of resolveRenderedEvent. Admins manage draft events too, so only the
 * operation is reauthorized; an event the actor can no longer reach is refused, never
 * swapped for the current preference.
 */
export async function resolveRenderedAdminEvent(
  actor: EventAccessActor,
  renderedEventId: string | null | undefined,
  operation: EventAccessOperation,
) {
  if (!renderedEventId) return undefined;
  const event = await resolveEventContextSelection(actor, { eventId: renderedEventId, source: "url" }, operation);
  if (!event) throw new ForbiddenError("Event is not available");
  return event;
}
