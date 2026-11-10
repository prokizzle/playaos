import { isEventFeatureEnabled } from "@playa-os/casl/features";
import type { DbSchema } from "@playa-os/db/client";
import { events, organizations } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import type { ShiftEventParticipation } from "./event-participation";
import { hasAttendanceWindow, isEligibleForShiftDate, requiresEventAttendanceWindow } from "./signup-guards";

/** Any Drizzle handle (client or transaction) that exposes the relational query API. */
type QueryDb = Pick<PostgresJsDatabase<DbSchema>, "query">;

/** Why an event's gates refuse a self-signup; each maps to the same message as `signUpMemberForShift`. */
export type EventShiftGateFailure =
  | { code: "feature_disabled"; error: string }
  | { code: "attendance_required"; error: string }
  | { code: "outside_attendance"; error: string };

export const SHIFT_SCHEDULING_DISABLED = "Shift scheduling is disabled for this event";
export const ATTENDANCE_DATES_REQUIRED = "Add your event arrival and departure dates before signing up for shifts";
export const OUTSIDE_ATTENDANCE_DATES = "This shift is outside the member's attendance dates";

/**
 * The event-path gates every shift-id-addressed self-signup writer applies to an event-tagged
 * shift (playa-0i3qp.11.70), so v1, embed and mobile admit exactly what `signUpMemberForShift`'s
 * event path admits:
 *
 *   1. the event's effective ShiftScheduling feature is on;
 *   2. when the event's ShelterManagement is on, the participation has both travel dates;
 *   3. the shift date falls inside the participation's travel window.
 *
 * Lifecycle (draft, archived), participation and the started check stay in each writer, next to
 * the shift lock. Call this under `lockShiftForSignup` with the locked participation, so a
 * concurrent travel-date edit cannot slip past it. It takes no lock itself.
 */
export async function checkEventShiftGates(
  db: QueryDb,
  orgId: string,
  eventId: string,
  participation: Pick<ShiftEventParticipation, "arrivalDate" | "departureDate">,
  shiftDate: string,
): Promise<EventShiftGateFailure | null> {
  const [event, org] = await Promise.all([
    db.query.events.findFirst({
      columns: { preset: true, featureOverrides: true },
      where: and(eq(events.id, eventId), eq(events.orgId, orgId)),
    }),
    db.query.organizations.findFirst({
      columns: { features: true, preset: true },
      where: eq(organizations.id, orgId),
    }),
  ]);
  const schedulingOn =
    !!event &&
    !!org &&
    isEventFeatureEnabled({
      orgFeatures: org.features as Record<string, unknown> | null,
      orgPreset: org.preset,
      eventPreset: event.preset,
      eventOverrides: event.featureOverrides,
      feature: "ShiftScheduling",
    });
  if (!schedulingOn) return { code: "feature_disabled", error: SHIFT_SCHEDULING_DISABLED };
  if (requiresEventAttendanceWindow(org, event) && !hasAttendanceWindow(participation)) {
    return { code: "attendance_required", error: ATTENDANCE_DATES_REQUIRED };
  }
  if (!isEligibleForShiftDate(shiftDate, participation.arrivalDate, participation.departureDate)) {
    return { code: "outside_attendance", error: OUTSIDE_ATTENDANCE_DATES };
  }
  return null;
}
