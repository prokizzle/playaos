import type { EventAccessActor } from "@playa-os/portal-auth";
import { isAdminRole } from "@playa-os/shared";

/**
 * Event-scope actor for an admin surface that also admits delegated admins. A delegate holds role
 * "member" with `adminRoles`, and the "manage" event check admits only admin roles, so a delegate
 * who passed the surface's own gate would still be denied the event scope.
 *
 * `verified` must be the result of that surface's own gate (for example `requireAdminContext()`
 * having returned, or `hasAdminRole("finance")`), never a request value. Once it is true, the
 * delegate is scoped as an organizer of their own org for this check only. When it is false the
 * actor is returned unchanged, so a plain member stays denied.
 */
export function delegatedScopeActor(actor: EventAccessActor, verified: boolean): EventAccessActor {
  if (!verified || isAdminRole(actor.role)) return actor;
  return { ...actor, role: "admin" };
}
