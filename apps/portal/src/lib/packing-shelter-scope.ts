import type { PackingShelterScope } from "@playa-os/portal-data/queries/packing";

import type { RequestEventScope } from "./request-event-scope";

/**
 * The shelters the packing shelter filter may read for this request (playa-0i3qp.11.5.12): the
 * scope's event, or the annual year when the year has no event. A year shared by several events
 * names no one event, so it reads no assignment and falls back to the explicit shelter or the
 * account preference rather than guessing.
 */
export function packingShelterScope(scope: RequestEventScope): PackingShelterScope {
  if (scope.kind === "event") return { kind: "event", eventId: scope.event.id };
  if (scope.kind === "annual") return { kind: "annual", year: scope.year };
  return { kind: "none" };
}
