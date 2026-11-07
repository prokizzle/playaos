import { headers } from "next/headers";
import { notFound } from "next/navigation";

import {
  type EventAccessActor,
  type EventAccessOperation,
  type EventContextSource,
  resolveEventContextAccess,
  resolveEventContextSelection,
} from "@playa-os/portal-auth";
import {
  EventReadOnlyError as CentralEventReadOnlyError,
  ForbiddenError,
  NotFoundError,
} from "@playa-os/portal-infra/errors";
import { isAdminRole } from "@playa-os/shared";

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

export const EVENT_READ_ONLY_REASON = "event_read_only";
export const EVENT_READ_ONLY_MESSAGE = "This event is archived and is read-only";

/**
 * A member write to an archived event. A ForbiddenError, so existing 403 handling still applies.
 * Admin rendered-scope writes throw the portal-infra EventReadOnlyError (code EVENT_READ_ONLY)
 * instead, imported here as CentralEventReadOnlyError; this one keeps code FORBIDDEN for members.
 */
export class EventReadOnlyError extends ForbiddenError {
  constructor() {
    super(EVENT_READ_ONLY_MESSAGE);
    this.extra = { reason: EVENT_READ_ONLY_REASON };
  }
}

const WRITE_OPERATIONS: ReadonlySet<EventAccessOperation> = new Set(["mutate_own", "mutate_confirmed_own"]);

/**
 * Reauthorize the event a member form was rendered for. Writes must not reread the shared
 * event-preference cookie: another tab may have switched events since the form rendered.
 * A missing rendered event stays a no-event write.
 *
 * - An unknown or foreign event, or a draft the actor is not an admin for, is a NotFoundError
 *   (ADR-132: never reveal an event the actor cannot see).
 * - A write to an archived event is a ForbiddenError with reason `event_read_only`.
 * - A read the access matrix allows returns the event, archived included.
 * - Anything else (an admin's draft, a refused read) is a ForbiddenError.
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
  const access = await resolveEventContextAccess(actor, { eventId: renderedEventId, source: "url" }, operation);
  const isWrite = WRITE_OPERATIONS.has(operation);
  if (access.status === "allowed") {
    if (access.event.status === "published") return access.event;
    if (access.event.status === "archived" && !isWrite) return access.event;
    throw new ForbiddenError("Event is not editable");
  }
  if (access.status === "missing" || (access.eventStatus === "draft" && !isAdminRole(actor.role))) {
    throw new NotFoundError("Event");
  }
  if (access.eventStatus === "archived" && isWrite) throw new EventReadOnlyError();
  throw new ForbiddenError("Event is not editable");
}

/**
 * Whether a Server Action re-authorizes the scope it rendered to write it (the default) or only to
 * read it. A write to an archived event is refused with EventReadOnlyError (ADR-132); a read is not.
 */
export type RenderedScopeAccess = "read" | "write";

export interface RenderedAdminEventOptions {
  /** Default `"write"`. Pass `"read"` only from an action that never writes the event. */
  access?: RenderedScopeAccess;
}

/**
 * Admin counterpart of resolveRenderedEvent. Admins manage draft events too, so only the
 * operation is reauthorized; an event the actor can no longer reach is refused, never
 * swapped for the current preference. A write (the default) to an archived event the actor can
 * reach is EventReadOnlyError. No rendered event stays a no-event (annual) action.
 */
export async function resolveRenderedAdminEvent(
  actor: EventAccessActor,
  renderedEventId: string | null | undefined,
  operation: EventAccessOperation,
  options: RenderedAdminEventOptions = {},
) {
  if (!renderedEventId) return undefined;
  const event = await resolveEventContextSelection(actor, { eventId: renderedEventId, source: "url" }, operation);
  if (!event) throw new ForbiddenError("Event is not available");
  if ((options.access ?? "write") === "write" && event.status === "archived") throw new CentralEventReadOnlyError();
  return event;
}
