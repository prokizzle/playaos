import { shelterAssignments, shelters } from "@playa-os/db/schema";
import type { ShiftScope } from "@playa-os/portal-data/shifts/scope";
import { and, eq, isNull } from "drizzle-orm";

/** Shelters in the scope: the event's, or the year's annual (`event_id IS NULL`) ones. Mirrors getShiftPlannerData. */
export const shelterScopeWhere = (scope: ShiftScope) =>
  scope.eventId ? eq(shelters.eventId, scope.eventId) : and(eq(shelters.year, scope.year), isNull(shelters.eventId));

/** Shelter assignments in the scope, so another event's placement never joins in. */
export const shelterAssignmentScopeWhere = (scope: ShiftScope) =>
  scope.eventId ? eq(shelterAssignments.eventId, scope.eventId) : isNull(shelterAssignments.eventId);
