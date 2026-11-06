import { notFound, redirect } from "next/navigation";

import { getEventById } from "@playa-os/db/queries";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { isAdminRole } from "@playa-os/shared";

import { type EventFormValues, isEventId } from "./event-form-input";

export type ManagedEvent = NonNullable<Awaited<ReturnType<typeof getEventById>>>;

/**
 * Event management is an org admin grant. Scoped finance/scholarship admins can open the
 * workspace's published events read-only, so they are sent back there rather than refused.
 */
export async function requireEventManager() {
  const context = await requireAdminContext();
  if (!isAdminRole(context.role)) redirect("/admin/events");
  return context;
}

/**
 * Load one of the admin's own org events. A malformed id, a missing event and another org's
 * event all render the same not-found page, so an event id never reveals another org's data.
 */
export async function loadManagedEvent(eventId: string): Promise<ManagedEvent> {
  const context = await requireEventManager();
  if (!isEventId(eventId)) notFound();
  const event = await getEventById(context.orgId, eventId);
  if (!event) notFound();
  return event;
}

export function toEventFormValues(event: ManagedEvent): EventFormValues {
  return {
    name: event.name,
    slug: event.slug,
    description: event.description ?? "",
    location: event.location ?? "",
    startDate: event.startDate ?? "",
    endDate: event.endDate ?? "",
    timezone: event.timezone ?? "",
    registrationMode: event.registrationMode,
    capacity: event.capacity === null ? "" : String(event.capacity),
  };
}

/** An event's local calendar date. Event dates carry no time, so they are formatted as UTC. */
export function formatEventDate(date: string | null): string {
  if (!date) return "Not set";
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}
