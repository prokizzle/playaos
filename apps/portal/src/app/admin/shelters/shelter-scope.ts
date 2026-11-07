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

/**
 * Whether the fee writer can bill this scope today. `calculateMemberFees` and
 * `applyUserFeeAssignment` still bill the server clock's year (playa-0i3qp.11.3.17), so they are
 * only safe for an annual scope whose year is the clock's year. An event scope, or an annual scope
 * read in another year (a January transfer of last year's RV), is left to the admin.
 */
export function feeWriterBillsScope(scope: AdminShelterScope, now: Date = new Date()): boolean {
  return !scope.eventId && now.getFullYear() === scope.year;
}

/** Shown when an annual shelter's fee cannot be moved: the writer would bill the clock's year. */
export function annualRvFeeNotMigrated(year: number) {
  return `RV add-on fee was not moved to the new owner for ${year} — adjust it manually.`;
}

/** Shown when an annual shelter's amperage changes outside its year: the writer would bill the clock's year. */
export function annualRvFeeNotUpdated(year: number) {
  return `Shelter saved, but the ${year} RV add-on fee was not updated — adjust it manually.`;
}

/** Shown to the admin when an event shelter's owner changes: the fee writer cannot move it yet. */
export const EVENT_RV_FEE_NOT_MIGRATED =
  "RV add-on fee was not moved to the new owner for this event yet — adjust it manually.";

/** Shown when an event RV shelter's amperage changes: the fee writer cannot re-tier it yet. */
export const EVENT_RV_FEE_NOT_UPDATED =
  "Shelter saved, but the RV add-on fee was not updated for this event yet — adjust it manually.";
