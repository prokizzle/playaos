/**
 * The shared "may this event's rows still be written?" check for admin writers that load a row by
 * id and so never pass through a rendered-scope helper (ADR-132: archived events are read-only).
 */

import type { Tx } from "@playa-os/db";
import { statusCountsAgainstMemberCap } from "@playa-os/db/plan-limits";
import { events } from "@playa-os/db/schema";
import { EventReadOnlyError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { isAdminRole } from "@playa-os/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { eventIdsInLockOrder } from "./event-lock-order";

/** A transaction or `dbAdmin`: only `select` is used. */
export type EventWritableExecutor = Pick<Tx, "select">;

const eventIdSchema = z.string().uuid();

/**
 * Whether a portal actor may see draft events (ADR-128: drafts are admin-only). The same rule as the
 * API's `isActiveAdminMember`: an admin role on an approved or active profile. Portal routes pass it
 * as `hideDrafts: !actorSeesDrafts(user)` to by-id member writes (playa-0i3qp.11.138).
 */
export function actorSeesDrafts(actor: { role: string | null; status: string | null }): boolean {
  return isAdminRole(actor.role) && statusCountsAgainstMemberCap(actor.status ?? "");
}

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
 *
 * `lock: "update"` reads it FOR UPDATE instead, for a writer whose statement then fires a trigger
 * that locks the event FOR UPDATE (`bike_rentals_event_window_guard`). Two writers that both held
 * FOR SHARE would each wait for the other to upgrade, and deadlock. Taking the trigger's mode up
 * front makes the second one wait here instead.
 *
 * `hideDrafts` is for a caller who may not see drafts (ADR-128: drafts are admin-only;
 * playa-0i3qp.11.127): a draft event is the same `NotFoundError` as an unknown one, checked before
 * the archive rule so a hidden event is never reported as read-only. The caller passes its own
 * visibility; this never infers it from a role.
 */
export async function assertEventWritable(
  executor: EventWritableExecutor,
  orgId: string,
  eventId: string | null,
  options: { lock?: "share" | "update"; hideDrafts?: boolean } = {},
): Promise<void> {
  if (eventId === null) return;
  if (!eventIdSchema.safeParse(eventId).success) throw new NotFoundError("Event", eventId);
  const [event] = await executor
    .select({ status: events.status })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId)))
    .limit(1)
    .for(options.lock ?? "share");
  if (!event || (options.hideDrafts && event.status === "draft")) throw new NotFoundError("Event", eventId);
  if (event.status === "archived") throw new EventReadOnlyError(eventId);
}

/**
 * `assertEventWritable` for a write that reaches rows of several events at once (a shared document
 * whose signatures span events). Null ids and duplicates are dropped. The remaining events are read
 * FOR SHARE in ONE statement ordered by id, the multi-event rule of the lock lattice
 * (context/knowledge/patterns/event-row-lock-order.md), so two such writers cannot lock the same
 * events in opposite orders. Take any org lock before calling. An archived event is refused with
 * `EventReadOnlyError`: `extra.eventId` is the first by id and `extra.eventIds` lists every archived
 * one, so a batch refusal can name them all. A missing, malformed or other-org event is
 * `NotFoundError`.
 *
 * `lock: "update"` reads them FOR UPDATE, for a batch that then confirms seats under the capacity
 * rule (`assertEventSeats`). `alsoLock` adds events locked in the same statement but never refused
 * when archived: a main event an annual write only mirrors onto, which the mirror skips when it is
 * archived.
 */
export async function assertEventsWritable(
  executor: EventWritableExecutor,
  orgId: string,
  eventIds: readonly (string | null)[],
  options: { lock?: "share" | "update"; alsoLock?: readonly string[] } = {},
): Promise<void> {
  const checked = new Set(eventIdsInLockOrder(eventIds.filter((id): id is string => id !== null)));
  // The lock order is the statement's ORDER BY; lowercasing keeps the found and archived lookups
  // below matching the lowercase ids PostgreSQL returns.
  const ids = eventIdsInLockOrder([...checked, ...(options.alsoLock ?? [])]);
  if (ids.length === 0) return;
  const malformed = ids.find((id) => !eventIdSchema.safeParse(id).success);
  if (malformed) throw new NotFoundError("Event", malformed);
  const rows = await executor
    .select({ id: events.id, status: events.status })
    .from(events)
    .where(and(eq(events.orgId, orgId), inArray(events.id, ids)))
    .orderBy(asc(events.id))
    .for(options.lock ?? "share");
  const found = new Set(rows.map((row) => row.id));
  const missing = ids.find((id) => !found.has(id));
  if (missing) throw new NotFoundError("Event", missing);
  const archived = rows.filter((row) => row.status === "archived" && checked.has(row.id)).map((row) => row.id);
  const [first] = archived;
  if (!first) return;
  const error = new EventReadOnlyError(first);
  error.extra = { eventId: first, eventIds: archived };
  throw error;
}
