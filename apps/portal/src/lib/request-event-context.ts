import { headers } from "next/headers";
import { notFound } from "next/navigation";

import {
  type EventAccessActor,
  type EventAccessOperation,
  type EventContextSource,
  resolveEventContextSelection,
} from "@playa-os/portal-auth";

/** Read and revalidate the event navigation preference forwarded by portal middleware. */
export async function getRequestEventContext(actor: EventAccessActor, operation: EventAccessOperation) {
  const requestHeaders = await headers();
  const eventId = requestHeaders.get("x-playaos-event-id");
  if (!eventId) return undefined;

  const source = requestHeaders.get("x-playaos-event-context-source");
  const contextSource: EventContextSource = source === "preference" ? "preference" : "url";
  const event = await resolveEventContextSelection(actor, { eventId, source: contextSource }, operation);
  if (!event && contextSource === "url") notFound();
  return event;
}
