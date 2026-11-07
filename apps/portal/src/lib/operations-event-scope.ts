import "server-only";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import {
  getRequestEventScope,
  type RenderableEventScope,
  type RequestEventScope,
  resolveRenderedEventScope,
} from "@/lib/request-event-scope";

/**
 * Event scope for an operations admin surface (ADR-132, decision 6): shelters and early-arrival
 * passes. Full admins and delegates holding the "operations" admin role pass; the page and every
 * action share this gate, so a delegate the page admits is not refused by the actions it binds,
 * and a plain member or a delegate with another sub-role is refused by both.
 */

export const OPERATIONS_ROLE_REQUIRED = "Operations role required";

/** The gate: an admin context with the "operations" sub-role, or null when it refuses. */
async function operationsCaller() {
  const { orgId, profileId, role, userId } = await requireAdminContext();
  if (!(await hasAdminRole("operations"))) return null;
  return { caller: { orgId, profileId, role }, userId };
}

/**
 * Page entry: gate, then the request's scope (archived events included, for a read-only view).
 * Null when the caller lacks the operations role, so the page can say so instead of erroring.
 */
export async function getOperationsPageScope(): Promise<{
  orgId: string;
  userId: string;
  scope: RequestEventScope;
} | null> {
  const operator = await operationsCaller();
  if (!operator) return null;
  const { caller, userId } = operator;
  return {
    orgId: caller.orgId,
    userId,
    scope: await getRequestEventScope(delegatedScopeActor(caller, true), "manage"),
  };
}

export interface OperationsActionContext {
  orgId: string;
  profileId: string;
  scope: RenderableEventScope;
}

/**
 * Action entry: gate, then re-authorize the scope the page rendered. Never reads the event cookie,
 * so a tab that switched events since render still writes to the event its page showed. Every
 * shelter and SAP action writes, so the resolver's default write access applies: an archived event
 * throws EventReadOnlyError (ADR-132). There is deliberately no read variant.
 */
export async function requireOperationsScope(scopeToken: unknown): Promise<OperationsActionContext> {
  const operator = await operationsCaller();
  if (!operator) throw new ForbiddenError(OPERATIONS_ROLE_REQUIRED);
  const { caller } = operator;
  const scope = await resolveRenderedEventScope(delegatedScopeActor(caller, true), scopeToken, "manage");
  return { orgId: caller.orgId, profileId: caller.profileId, scope };
}
