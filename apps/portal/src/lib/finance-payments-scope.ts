import "server-only";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import type { PaymentReadScope } from "@playa-os/portal-data/payments/read-scope";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { financeScopeActor } from "@/lib/finance-event-scope";
import {
  getRequestEventScope,
  type RenderableEventScope,
  type RequestEventScope,
  resolveRenderedEventScope,
} from "@/lib/request-event-scope";

/**
 * Event scope for the admin payments page (ADR-132, playa-0i3qp.11.3.16). Full admins and delegates
 * holding the "finance" admin role pass; the page and every action share this gate, so a delegate
 * the page admits is not refused by the actions it binds, and anyone else is refused by both.
 */

export const FINANCE_ROLE_REQUIRED = "Finance role required";

/** The gate: an admin context with the "finance" sub-role, or null when it refuses. */
async function financeCaller() {
  const { orgId, profileId, role, userId } = await requireAdminContext();
  if (!(await hasAdminRole("finance"))) return null;
  return { caller: { orgId, profileId, role }, userId };
}

async function requireFinanceCaller() {
  const finance = await financeCaller();
  if (!finance) throw new ForbiddenError(FINANCE_ROLE_REQUIRED);
  return finance.caller;
}

/**
 * Page entry: gate, then the request's scope (archived events included: their ledger stays open for
 * reconciliation). Null when the caller lacks the finance role, so the page can say so.
 */
export async function getFinancePaymentsPageScope(): Promise<{
  orgId: string;
  userId: string;
  scope: RequestEventScope;
} | null> {
  const finance = await financeCaller();
  if (!finance) return null;
  const { caller, userId } = finance;
  return {
    orgId: caller.orgId,
    userId,
    scope: await getRequestEventScope(financeScopeActor(caller, true), "manage"),
  };
}

export interface FinancePaymentsContext {
  orgId: string;
  profileId: string;
  scope: RenderableEventScope;
}

/**
 * Config entry (fee tier assignment, discounts): gate, then re-authorize the scope the page
 * rendered, never the event cookie. The resolver's default write access refuses an archived event
 * with EventReadOnlyError.
 */
export async function requireFinancePaymentsScope(scopeToken: unknown): Promise<FinancePaymentsContext> {
  const caller = await requireFinanceCaller();
  const scope = await resolveRenderedEventScope(financeScopeActor(caller, true), scopeToken, "manage");
  return { orgId: caller.orgId, profileId: caller.profileId, scope };
}

/**
 * Reconciliation entry (recording a manual payment or a refund): same gate and re-authorization,
 * but an archived event resolves, because money arrives and is returned after an event ends.
 * Only those two actions may call it (pinned in finance-payments-scope.test.ts).
 */
export async function requireFinanceReconciliationScope(scopeToken: unknown): Promise<FinancePaymentsContext> {
  const caller = await requireFinanceCaller();
  const scope = await resolveRenderedEventScope(financeScopeActor(caller, true), scopeToken, "manage", {
    access: "read",
  });
  return { orgId: caller.orgId, profileId: caller.profileId, scope };
}

/**
 * Org-wide reconciliation entry (the unattributed payments queue, playa-0i3qp.11.69): the same
 * finance gate, with no event scope. An unattributed payment belongs to no event yet, so binding
 * the queue to a rendered event would hide it whenever no event scope resolves.
 */
export async function requireFinanceOrgCaller(): Promise<{ orgId: string; profileId: string }> {
  const { orgId, profileId } = await requireFinanceCaller();
  return { orgId, profileId };
}

/** Page form of requireFinanceOrgCaller: null when the caller lacks the finance role. */
export async function getFinanceOrgCaller(): Promise<{ orgId: string; profileId: string } | null> {
  const finance = await financeCaller();
  return finance ? { orgId: finance.caller.orgId, profileId: finance.caller.profileId } : null;
}

/** The payment ledger of a rendered scope: the event's lines, or the year's annual lines. */
export function toPaymentScope(scope: RenderableEventScope): PaymentReadScope {
  return scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };
}
