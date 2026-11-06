import type { EventAccessActor } from "@playa-os/portal-auth";
import { isAdminRole } from "@playa-os/shared";

/**
 * Event-scope actor for the finance settings surfaces (fees, discounts, commitments, add-ons,
 * member add-ons). Finance delegates hold role "member" with adminRoles ["finance"], and the
 * "manage" event check admits only admin roles. Pass the caller's own `hasAdminRole("finance")`
 * result: once that gate has passed, the delegate is scoped as an organizer of their own org for
 * this check only. Without it the actor is returned unchanged, so a plain member stays denied.
 */
export function financeScopeActor(actor: EventAccessActor, financeVerified: boolean): EventAccessActor {
  if (!financeVerified || isAdminRole(actor.role)) return actor;
  return { ...actor, role: "admin" };
}
