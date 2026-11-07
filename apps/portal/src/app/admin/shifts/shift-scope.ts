import "server-only";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import type { ShiftScope } from "@playa-os/portal-data/shifts/scope";
import { ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import {
  getRequestEventScope,
  type RenderableEventScope,
  type RequestEventScope,
  resolveRenderedEventScope,
} from "@/lib/request-event-scope";

/**
 * Event scope for the admin shift planner (ADR-132, playa-0i3qp.11.2.10).
 *
 * The planner is an operations surface: full admins and delegates holding the "operations" admin
 * role. Pages and actions share one gate so a delegate the page admits is not refused by the
 * actions it binds, and a plain member is refused by both.
 */

export interface ShiftActionContext {
  orgId: string;
  profileId: string;
  scope: ShiftScope;
}

export const SHIFT_OPERATOR_REQUIRED = "Operations role required";

/**
 * The planner's gate: an admin context with the "operations" sub-role. Returns the caller, or
 * null when the gate refuses. Resolvers below pass `delegatedScopeActor(caller, true)`: the gate
 * just passed, so a delegate is scoped as an organizer of their own org.
 */
async function shiftOperator() {
  const { orgId, profileId, role, userId } = await requireAdminContext();
  if (!(await hasAdminRole("operations"))) return null;
  return { caller: { orgId, profileId, role }, userId };
}

/**
 * The planner's gate without a scope, for org-wide planner settings such as shift types. Returns
 * the caller; throws ForbiddenError without the operations role.
 */
export async function requireShiftOperator() {
  const operator = await shiftOperator();
  if (!operator) throw new ForbiddenError(SHIFT_OPERATOR_REQUIRED);
  return operator.caller;
}

/** The shift scope of a rendered event scope: the event's shifts, or the year's untagged ones. */
export function toShiftScope(scope: RenderableEventScope): ShiftScope {
  return scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };
}

/**
 * Page entry: gate, then the request's scope (archived events included, for a read-only view).
 * Null when the caller lacks the operations role, so the page can say so instead of erroring.
 */
export async function getShiftPageScope(): Promise<{
  orgId: string;
  userId: string;
  scope: RequestEventScope;
} | null> {
  const operator = await shiftOperator();
  if (!operator) return null;
  const { caller, userId } = operator;
  return {
    orgId: caller.orgId,
    userId,
    scope: await getRequestEventScope(delegatedScopeActor(caller, true), "manage"),
  };
}

/**
 * Write entry: gate, then re-authorize the scope the page rendered. Never reads the event cookie,
 * so a tab that switched events since render still writes to the event its planner showed. The
 * resolver's default write access refuses an archived event with EventReadOnlyError (ADR-132).
 */
export async function requireShiftScope(scopeToken: unknown): Promise<ShiftActionContext> {
  const caller = await requireShiftOperator();
  const rendered = await resolveRenderedEventScope(delegatedScopeActor(caller, true), scopeToken, "manage");
  return { orgId: caller.orgId, profileId: caller.profileId, scope: toShiftScope(rendered) };
}

/**
 * Lookup entry for the planner's read-only queries (shift-query-actions.ts): same gate and
 * re-authorization, but an archived event resolves so its planner still loads. Never write with it.
 */
export async function requireShiftReadScope(scopeToken: unknown): Promise<ShiftActionContext> {
  const caller = await requireShiftOperator();
  const rendered = await resolveRenderedEventScope(delegatedScopeActor(caller, true), scopeToken, "manage", {
    access: "read",
  });
  return { orgId: caller.orgId, profileId: caller.profileId, scope: toShiftScope(rendered) };
}

/** Whether a locked shift row belongs to the scope. Mirrors shiftScopeWhere. */
export function shiftRowInScope(row: { event_id: string | null; year: number }, scope: ShiftScope): boolean {
  if (scope.eventId) return row.event_id?.toLowerCase() === scope.eventId.toLowerCase();
  return row.event_id === null && row.year === scope.year;
}

/** Refuse a locked row outside the scope as missing, so another event's shift is never revealed. */
export function assertShiftRowInScope(
  row: { event_id: string | null; year: number } | undefined,
  scope: ShiftScope,
  label = "Shift",
): asserts row is { event_id: string | null; year: number } {
  if (!row || !shiftRowInScope(row, scope)) throw new NotFoundError(label);
}

/** Refuse a date the scope cannot hold. New rows take the scope's year, never the clock's. */
export function assertDatesInShiftScope(dates: readonly string[], scope: ShiftScope): void {
  const outside = dates.find((date) => Number(date.slice(0, 4)) !== scope.year);
  if (outside === undefined) return;
  const target = scope.eventId ? `this event's year (${scope.year})` : `year ${scope.year}`;
  throw new ValidationError(`Shift date ${outside} is outside ${target}`);
}

/** The scope columns a new shift row takes. */
export function shiftScopeColumns(scope: ShiftScope): { year: number; eventId: string | null } {
  return { year: scope.year, eventId: scope.eventId ?? null };
}
