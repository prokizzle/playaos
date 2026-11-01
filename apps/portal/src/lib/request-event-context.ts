import { headers } from "next/headers";
import { notFound } from "next/navigation";

import {
  type EventAccessActor,
  type EventAccessOperation,
  type EventContextSource,
  resolveEventContextSelection,
} from "@playa-os/portal-auth";

type ResolvedEvent = NonNullable<Awaited<ReturnType<typeof resolveEventContextSelection>>>;

interface RequestEventContextOptions {
  allowEvent?: (event: ResolvedEvent) => boolean;
}

/** Read and revalidate the event navigation preference forwarded by portal middleware. */
export async function getRequestEventContext(
  actor: EventAccessActor,
  operation: EventAccessOperation,
  options: RequestEventContextOptions = {},
) {
  const requestHeaders = await headers();
  const eventId = requestHeaders.get("x-playaos-event-id");
  if (!eventId) return undefined;

  const source = requestHeaders.get("x-playaos-event-context-source");
  const contextSource: EventContextSource = source === "preference" ? "preference" : "url";
  const event = await resolveEventContextSelection(actor, { eventId, source: contextSource }, operation);
  const selectedEvent = event && (!options.allowEvent || options.allowEvent(event)) ? event : undefined;
  if (!selectedEvent && contextSource === "url") notFound();
  return selectedEvent;
}
