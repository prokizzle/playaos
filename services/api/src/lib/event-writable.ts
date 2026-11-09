/**
 * The archived-event write check for an id-keyed route (ADR-128/132): the row is loaded by id, so
 * no scope resolver ran. Thin adapter over portal-data `assertEventWritable`, with its errors as
 * API errors: a missing or foreign event is 404, an archived event is 403 EVENT_READ_ONLY.
 *
 * Pass the transaction when the route has one: the event row is then held FOR SHARE until commit,
 * so an archive cannot land between this check and the write. With `dbAdmin` it is a pre-check.
 */

import {
  assertEventsWritable,
  assertEventWritable,
  type EventWritableExecutor,
} from "@playa-os/portal-data/org/event-writable";
import { NotFoundError as DomainNotFoundError } from "@playa-os/portal-infra/errors/errors";

import { ApiError, NotFoundError } from "./errors";

export async function assertRowEventWritable(
  executor: EventWritableExecutor,
  orgId: string,
  eventId: string | null,
): Promise<void> {
  try {
    await assertEventWritable(executor, orgId, eventId);
  } catch (error) {
    // EventReadOnlyError passes through; errorHandler maps it to 403 EVENT_READ_ONLY.
    if (error instanceof DomainNotFoundError) throw new NotFoundError("Event", eventId ?? undefined);
    throw error;
  }
}

/** `assertRowEventWritable` for rows of several events: one ordered FOR SHARE read (portal-data). */
export async function assertRowEventsWritable(
  executor: EventWritableExecutor,
  orgId: string,
  eventIds: readonly (string | null)[],
): Promise<void> {
  try {
    await assertEventsWritable(executor, orgId, eventIds);
  } catch (error) {
    if (error instanceof DomainNotFoundError) throw new NotFoundError("Event");
    throw error;
  }
}

/**
 * Run a portal-data checked writer (playa-0i3qp.11.2.43) and answer its not-found as the API's 404
 * NOT_FOUND, keeping the domain message ("Owner not found: <id>", "Event not found: <id>"). It names
 * only ids the caller sent. Without this the domain error is not an ApiError and becomes a 500.
 * EventReadOnlyError passes through to errorHandler's 403 EVENT_READ_ONLY.
 */
export async function withDomainNotFound<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof DomainNotFoundError) throw new ApiError(error.message, "NOT_FOUND", 404);
    throw error;
  }
}
