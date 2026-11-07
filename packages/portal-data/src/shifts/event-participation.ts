import { type LockedShiftParticipation, participatesInShiftEvent } from "@playa-os/db";
import type { DbSchema } from "@playa-os/db/client";
import { eventParticipations, events } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

/** Any Drizzle handle (client or transaction) that exposes the relational query API. */
type QueryDb = Pick<PostgresJsDatabase<DbSchema>, "query">;

/** A member's participation in one event, reduced to what shift signup needs (ADR-132). */
export interface ShiftEventParticipation {
  arrivalDate: string | null;
  departureDate: string | null;
  /** Confirmed and not `not_attending`: the only state that may take the event's shifts. */
  participates: boolean;
}

/**
 * Load the member's `event_participations` row for an event-tagged shift (org-scoped).
 *
 * The participation FK on `shift_signups` only proves a row exists; this applies the same
 * rule as the read path (`getShiftScopeTravel`) and `signUpMemberForShift`, so a pending or
 * declined participant is refused at signup as well as shown ineligible.
 */
export async function loadShiftEventParticipation(
  db: QueryDb,
  orgId: string,
  eventId: string,
  profileId: string,
): Promise<ShiftEventParticipation> {
  const participation = await db.query.eventParticipations.findFirst({
    columns: { arrivalDate: true, departureDate: true, attendanceResponse: true, status: true },
    where: and(
      eq(eventParticipations.orgId, orgId),
      eq(eventParticipations.eventId, eventId),
      eq(eventParticipations.profileId, profileId),
    ),
  });
  return {
    arrivalDate: participation?.arrivalDate ?? null,
    departureDate: participation?.departureDate ?? null,
    participates: participation?.status === "confirmed" && participation.attendanceResponse !== "not_attending",
  };
}

/**
 * The participation rule applied to a row read under `lockShiftForSignup` (playa-0i3qp.5), so
 * every signup path decides on the locked, authoritative status. A missing row never participates.
 */
export function participationFromLocked(row: LockedShiftParticipation | undefined): ShiftEventParticipation {
  return {
    arrivalDate: row?.arrival_date ?? null,
    departureDate: row?.departure_date ?? null,
    participates: participatesInShiftEvent(row),
  };
}

/**
 * How a member write may treat an event-tagged shift (ADR-128 lifecycle, same rule as
 * `restrictApplicationScopeForApplicant`): `hidden` for a draft or missing event, which is
 * answered like a foreign shift; `read_only` for an archived event; `open` when published.
 */
export type ShiftEventWriteAccess = "open" | "hidden" | "read_only";

/** Load the write access a member has to an event's shifts (org-scoped). */
export async function loadShiftEventWriteAccess(
  db: QueryDb,
  orgId: string,
  eventId: string,
): Promise<ShiftEventWriteAccess> {
  return (await loadShiftEvent(db, orgId, eventId)).access;
}

/**
 * Write access plus the event's timezone, so started-checks on an event shift use event-local
 * time rather than the camp default (playa-0i3qp.5). `timeZone` is undefined when the event has none.
 */
export async function loadShiftEvent(
  db: QueryDb,
  orgId: string,
  eventId: string,
): Promise<{ access: ShiftEventWriteAccess; timeZone: string | undefined }> {
  const event = await db.query.events.findFirst({
    columns: { status: true, timezone: true },
    where: and(eq(events.orgId, orgId), eq(events.id, eventId)),
  });
  const timeZone = event?.timezone ?? undefined;
  if (event?.status === "published") return { access: "open", timeZone };
  if (event?.status === "archived") return { access: "read_only", timeZone };
  return { access: "hidden", timeZone };
}

/** Refusal message for a member write on an archived event's shift. */
export const SHIFT_EVENT_READ_ONLY = "This event is archived and its shifts are read-only";
