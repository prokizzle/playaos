import type { EventAccessActor } from "@playa-os/portal-auth";

import { delegatedScopeActor } from "./delegated-event-scope";
import { type RenderableEventScope, resolveRenderedEventScope } from "./request-event-scope";

/**
 * Re-authorize the scope an admin page rendered (ADR-132): never the event cookie, the active year
 * or the server clock. For admin Server Actions that only read the scope's rows (exports, contact
 * syncs to an outside service), so an archived event stays readable.
 *
 * The caller must pass the context its own `requireAdminContext()` returned: the admin gate stays
 * in the action, where the PLA-1083 auth guard can see it.
 */
export function resolveAdminReadScope(caller: EventAccessActor, scopeToken: unknown): Promise<RenderableEventScope> {
  return resolveRenderedEventScope(delegatedScopeActor(caller, true), scopeToken, "manage", { access: "read" });
}
