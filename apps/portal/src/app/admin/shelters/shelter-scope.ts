import { feeAssignments, shelterAssignments, shelters } from "@playa-os/db/schema";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { and, eq, isNull, type SQL } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * Shelter scope of a rendered event scope (ADR-132, playa-0i3qp.11.2.12): an event's shelters, or
 * the year's annual (`event_id IS NULL`) shelters. Never the server clock.
 */
export interface AdminShelterScope {
  year: number;
  eventId?: string;
}

export function toShelterScope(scope: RenderableEventScope): AdminShelterScope {
  return scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };
}

/** Shelters in the scope. */
export function shelterScopeWhere(scope: AdminShelterScope): SQL {
  return scope.eventId
    ? eq(shelters.eventId, scope.eventId)
    : (and(isNull(shelters.eventId), eq(shelters.year, scope.year)) as SQL);
}

/**
 * Assignments in the scope. An annual assignment stores no year; its shelter is already checked
 * against the scope by the caller, so only the event column is compared here.
 */
export function assignmentScopeWhere(scope: AdminShelterScope): SQL {
  return scope.eventId ? eq(shelterAssignments.eventId, scope.eventId) : isNull(shelterAssignments.eventId);
}

/**
 * The fee rows a shelter in the scope bills: the event's, or the scope year's annual rows. Never
 * the clock year, so a January write does not reach the wrong year's fee.
 */
export function feeScopeWhere(scope: AdminShelterScope): SQL {
  return scope.eventId
    ? eq(feeAssignments.eventId, scope.eventId)
    : (and(isNull(feeAssignments.eventId), eq(feeAssignments.year, scope.year)) as SQL);
}

/** Whether a shelter row belongs to the scope. Mirrors shelterScopeWhere. */
export function shelterRowInScope(row: { eventId: string | null; year: number | null }, scope: AdminShelterScope) {
  if (scope.eventId) return row.eventId?.toLowerCase() === scope.eventId.toLowerCase();
  return row.eventId === null && row.year === scope.year;
}

/** Refuse a row outside the scope as missing, so another event's shelter is never revealed. */
export function assertShelterInScope<T extends { eventId: string | null; year: number | null }>(
  row: T | undefined,
  scope: AdminShelterScope,
  label = "Shelter",
): asserts row is T {
  if (!row || !shelterRowInScope(row, scope)) throw new NotFoundError(label);
}
