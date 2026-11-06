import type { EventAccessActor } from "@playa-os/portal-auth";

import { delegatedScopeActor } from "./delegated-event-scope";

/**
 * Event-scope actor for the finance settings surfaces (fees, discounts, commitments, add-ons,
 * member add-ons). Finance delegates hold role "member" with adminRoles ["finance"]. Pass the
 * caller's own `hasAdminRole("finance")` result; see `delegatedScopeActor` for the rule.
 */
export function financeScopeActor(actor: EventAccessActor, financeVerified: boolean): EventAccessActor {
  return delegatedScopeActor(actor, financeVerified);
}
