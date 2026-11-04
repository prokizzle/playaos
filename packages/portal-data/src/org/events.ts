import { dbAdmin } from "@playa-os/db/client";
import { events } from "@playa-os/db/schema";
import { and, asc, eq } from "drizzle-orm";

export const EVENT_STATUSES = ["draft", "published", "archived"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export interface OrgEventSummary {
  id: string;
  name: string;
  status: EventStatus;
  startDate: string | null;
  endDate: string | null;
  timezone: string | null;
}

/** A camp's events with the given status (published by default), earliest first. */
export async function listOrgEvents(orgId: string, options: { status?: EventStatus } = {}): Promise<OrgEventSummary[]> {
  const status = options.status ?? "published";
  const rows = await dbAdmin.query.events.findMany({
    where: and(eq(events.orgId, orgId), eq(events.status, status)),
    columns: { id: true, name: true, status: true, startDate: true, endDate: true, timezone: true },
    orderBy: [asc(events.startDate), asc(events.name)],
  });
  return rows.map((row) => ({ ...row, status: toEventStatus(row.status, row.id) }));
}

function isEventStatus(value: string): value is EventStatus {
  return (EVENT_STATUSES as readonly string[]).includes(value);
}

/**
 * Drizzle types events.status as text; events_status_check limits it to EVENT_STATUSES. A
 * value outside that set means the check and this list have drifted, so fail loudly.
 */
function toEventStatus(value: string, eventId: string): EventStatus {
  if (!isEventStatus(value)) throw new Error(`Event ${eventId} has unknown status "${value}"`);
  return value;
}
