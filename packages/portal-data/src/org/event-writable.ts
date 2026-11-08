/**
 * The shared "may this event's rows still be written?" check for admin writers that load a row by
 * id and so never pass through a rendered-scope helper (ADR-132: archived events are read-only).
 */

import type { Tx } from "@playa-os/db";
import { events } from "@playa-os/db/schema";
import { EventReadOnlyError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

/** A transaction or `dbAdmin`: only `select` is used. */
export type EventWritableExecutor = Pick<Tx, "select">;

const eventIdSchema = z.string().uuid();

/**
 * Refuse a write to an archived event's rows.
 *
 * - `eventId` null is an annual (year-scoped) row: always writable, returns without a query. Callers
 *   pass the row's `event_id` as loaded, so they never branch on it themselves.
 * - A missing, malformed or other-org event is `NotFoundError("Event", eventId)`, as in
 *   `lockWritableEvent` (event-requirement-writes.ts).
 * - An archived event is `EventReadOnlyError`. Draft and published events are writable.
 *
 * The event row is read FOR SHARE. Inside a transaction that holds the lock until commit, so an
 * archive of the event waits for this write (and a write waits for an archive in flight). Outside
 * one the lock ends with the statement: a pre-check only, which the caller should say.
 */
export async function assertEventWritable(
  executor: EventWritableExecutor,
  orgId: string,
  eventId: string | null,
): Promise<void> {
  if (eventId === null) return;
  if (!eventIdSchema.safeParse(eventId).success) throw new NotFoundError("Event", eventId);
  const [event] = await executor
    .select({ status: events.status })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId)))
    .limit(1)
    .for("share");
  if (!event) throw new NotFoundError("Event", eventId);
  if (event.status === "archived") throw new EventReadOnlyError(eventId);
}
