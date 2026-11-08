/**
 * The write rule for a resolved event scope (ADR-128/132: archived events are read-only). Kept apart
 * from `event-scope.ts` so it stays pure: no database import, safe to bundle and to unit test.
 */

import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";

import type { EventScopeResolution } from "./event-scope";

/** Whether a resolved scope is for reading or for a write (ADR-132: archived events are read-only). */
export type EventScopeAccess = "read" | "write";

/**
 * Apply the write rule to a resolution (ADR-128/132: archived events are read-only).
 *
 * - An archived event, named by `eventId` or as the only match for a year, is `EventReadOnlyError`
 *   carrying its id.
 * - An ambiguous year drops archived candidates, since none of them can be written. When none is
 *   left the request is `EventReadOnlyError`; otherwise it stays `event_required` with the rest,
 *   even if one remains: the caller still names the event.
 * - Every other outcome is returned unchanged.
 *
 * A fast-fail before any write. It takes no lock, so a writer that must not race an archive also
 * calls `assertEventWritable` inside its transaction, which stays authoritative. `resolveEventScope`
 * itself still decides scope only.
 */
export function assertEventScopeWritable(resolution: EventScopeResolution): EventScopeResolution {
  if (resolution.status === "event") {
    if (resolution.event.status === "archived") throw new EventReadOnlyError(resolution.event.id);
    return resolution;
  }
  if (resolution.status !== "event_required") return resolution;
  const candidates = resolution.candidates.filter((candidate) => candidate.status !== "archived");
  if (candidates.length === 0) throw new EventReadOnlyError();
  return candidates.length === resolution.candidates.length ? resolution : { ...resolution, candidates };
}
