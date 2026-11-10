import {
  hasShiftStarted,
  lockShiftForSignup,
  lockShiftRows,
  promoteShiftWaitlist,
  resolveSelfSignupCapacity,
} from "@playa-os/db";
import type { DbSchema } from "@playa-os/db/client";
import { shiftSignups, shifts } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import {
  loadShiftEvent,
  loadShiftEventWriteAccess,
  participationFromLocked,
  SHIFT_EVENT_READ_ONLY,
} from "./event-participation";
import { checkEventShiftGates } from "./event-shift-gates";

type Db = PostgresJsDatabase<DbSchema>;

export { resolveSelfSignupCapacity };

type SignupErrorCode =
  | "shift_not_found"
  | "not_published"
  | "already_started"
  | "already_signed_up"
  | "not_participant"
  | "event_read_only"
  | "feature_disabled"
  | "attendance_required"
  | "outside_attendance"
  | "internal";

type CancelErrorCode =
  | "signup_not_found"
  | "not_your_signup"
  | "shift_already_started"
  | "event_read_only"
  | "internal";

const EVENT_READ_ONLY = { ok: false, code: "event_read_only", error: SHIFT_EVENT_READ_ONLY } as const;
const SHIFT_NOT_FOUND = { ok: false, code: "shift_not_found", error: "Shift not found" } as const;

type SignupResult =
  | { ok: true; value: { signupId: string; waitlisted: boolean } }
  | { ok: false; code: SignupErrorCode; error: string };
type CancelResult =
  | { ok: true; value: { canceled: true; promotedSignupId: string | null } }
  | { ok: false; code: CancelErrorCode; error: string };

/** FK that keeps an event-tagged signup to the event's participants (migration 20261029224608). */
const PARTICIPATION_FK = "shift_signups_participation_same_event_fkey";
const MAX_CAUSE_DEPTH = 5;
const NOT_PARTICIPANT: SignupResult = {
  ok: false,
  code: "not_participant",
  error: "Member is not a participant of this shift's event",
};

/**
 * Whether an error is the participation FK violation (23503 on {@link PARTICIPATION_FK}): the
 * member has no `event_participations` row for the shift's event. Drizzle wraps the driver error
 * in `cause`, so a bounded chain is inspected; postgres-js names the constraint `constraint_name`.
 */
export function isNotParticipantError(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current && typeof current === "object"; depth++) {
    const record = current as { code?: unknown; constraint_name?: unknown; constraint?: unknown; cause?: unknown };
    if (record.code === "23503" && (record.constraint_name ?? record.constraint) === PARTICIPATION_FK) return true;
    current = record.cause;
  }
  return false;
}

/**
 * Sign up for a shift. All 4 behavioral gates:
 * 1. Capacity — if at maxSlots, signup goes to waitlist (waitlisted_at = now)
 * 2. Unique — UNIQUE(shiftId, userId) prevents double-signup
 * 3. Published-only — rejects unpublished shifts
 * 4. Time windows — rejects past-start shifts
 *
 * An event-tagged shift admits only the event's confirmed, attending participants; anyone
 * else is `not_participant` rather than an internal error. The participation FK only proves
 * a row exists, so the status rule is checked explicitly on the participation row, locked
 * FOR SHARE before the shift (`lockShiftForSignup`) so leaving the event cannot race it.
 * Started-checks on an event shift use the event's timezone. Under the lock, an event shift also
 * gets `signUpMemberForShift`'s event-path gates (`checkEventShiftGates`): `feature_disabled`,
 * `attendance_required`, `outside_attendance` (playa-0i3qp.11.70).
 */
export async function signUpForShift(input: {
  db: Db;
  orgId: string;
  shiftId: string;
  userId: string;
  role?: string;
}): Promise<SignupResult> {
  const { db, orgId, shiftId, userId, role } = input;

  try {
    // Gate 4a: load shift (org-scoped), check published + not started
    const shift = await db.query.shifts.findFirst({
      where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)),
      columns: { id: true, isPublished: true, startTime: true, maxSlots: true, shiftDate: true, eventId: true },
    });
    if (!shift) return { ok: false, code: "shift_not_found", error: "Shift not found" };
    // ADR-128 visibility first: a draft event's shift is answered like a foreign one, so no later
    // check (published, started) can reveal its state; an archived event is read-only.
    const preflight = shift.eventId
      ? await loadShiftEvent(db, orgId, shift.eventId)
      : { access: "open" as const, timeZone: undefined };
    if (preflight.access === "hidden") return SHIFT_NOT_FOUND;
    if (preflight.access === "read_only") return EVENT_READ_ONLY;
    if (!shift.isPublished) return { ok: false, code: "not_published", error: "Shift is not published" };

    if (hasShiftStarted({ ...shift, timeZone: preflight.timeZone }))
      return { ok: false, code: "already_started", error: "Shift has already started" };

    const signupId = crypto.randomUUID();

    // Lock the participation row, then the shift row, while checking capacity and inserting so
    // concurrent signups serialize and a concurrent leave cannot deadlock or race the insert.
    return await db.transaction<SignupResult>(async (tx) => {
      const locked = await lockShiftForSignup(tx, orgId, shiftId, [userId]);
      if (!locked) return SHIFT_NOT_FOUND;
      const lockedShift = locked.shift;
      const timeZone = locked.eventTimeZone ?? undefined;
      // Re-checked against the locked row (the shift may have been retagged or the event
      // unpublished since the preflight), again before any state-revealing check.
      const access = lockedShift.event_id ? await loadShiftEventWriteAccess(tx, orgId, lockedShift.event_id) : "open";
      if (access === "hidden") return SHIFT_NOT_FOUND;
      if (access === "read_only") return EVENT_READ_ONLY;
      if (!lockedShift.is_published) return { ok: false, code: "not_published", error: "Shift is not published" };
      if (hasShiftStarted({ shiftDate: lockedShift.shift_date, startTime: lockedShift.start_time, timeZone }))
        return { ok: false, code: "already_started", error: "Shift has already started" };
      if (lockedShift.event_id) {
        const participation = participationFromLocked(locked.participations.get(userId));
        if (!participation.participates) return NOT_PARTICIPANT;
        // The event path's feature and travel gates (playa-0i3qp.11.70), on the locked participation.
        const gate = await checkEventShiftGates(tx, orgId, lockedShift.event_id, participation, lockedShift.shift_date);
        if (gate) return { ok: false, ...gate };
      }
      await promoteShiftWaitlist(tx, orgId, shiftId, { timeZone });

      const activeCount = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(shiftSignups)
        .where(
          and(
            eq(shiftSignups.shiftId, shiftId),
            eq(shiftSignups.orgId, orgId),
            isNull(shiftSignups.waitlistedAt),
            isNull(shiftSignups.canceledAt),
          ),
        );
      const atCapacity = activeCount[0].count >= resolveSelfSignupCapacity(lockedShift.max_slots);

      // A separate cancellation protocol may leave capacity free without promoting
      // its existing queue. New self-signups must not jump ahead of those members.
      const queued = await tx.query.shiftSignups.findFirst({
        columns: { id: true },
        where: and(
          eq(shiftSignups.orgId, orgId),
          eq(shiftSignups.shiftId, shiftId),
          isNull(shiftSignups.canceledAt),
          isNotNull(shiftSignups.waitlistedAt),
        ),
      });
      const mustWaitlist = atCapacity || !!queued;
      // Retained canceled rows keep their identity, but active/queued duplicates
      // cannot be changed through self-signup.
      const waitlistedAt = mustWaitlist ? new Date().toISOString() : null;
      const [inserted] = await tx
        .insert(shiftSignups)
        .values({
          id: signupId,
          shiftId,
          userId,
          orgId,
          role: role ?? "volunteer",
          ...(waitlistedAt ? { waitlistedAt } : {}),
        })
        .onConflictDoUpdate({
          target: [shiftSignups.shiftId, shiftSignups.userId],
          set: {
            canceledAt: null,
            waitlistedAt,
            status: "signed_up",
            signedUpByUserId: userId,
            role: role ?? "volunteer",
            forceAssigned: false,
          },
          setWhere: and(
            eq(shiftSignups.orgId, orgId),
            eq(shiftSignups.shiftId, shiftId),
            eq(shiftSignups.userId, userId),
            isNotNull(shiftSignups.canceledAt),
          ),
        })
        .returning({ id: shiftSignups.id, waitlistedAt: shiftSignups.waitlistedAt });
      if (!inserted) return { ok: false, code: "already_signed_up", error: "Already signed up for this shift" };
      return { ok: true, value: { signupId: inserted.id, waitlisted: inserted.waitlistedAt !== null } };
    });
  } catch (err) {
    if (isNotParticipantError(err)) return NOT_PARTICIPANT;
    logError(err, { action: "shifts/signup", extra: { orgId, shiftId, userId } });
    return { ok: false, code: "internal", error: "Failed to sign up for shift" };
  }
}

/**
 * Cancel a shift signup. Gate 4b: can't cancel after the shift starts.
 * Gate 3 (waitlist auto-promotion): removing an occupying signup promotes the
 * oldest queued member only when locked capacity has room. Queued/historical
 * cancellations never free a slot.
 */
export async function cancelShiftSignup(input: {
  db: Db;
  orgId: string;
  signupId: string;
  userId: string;
  /** When set, cancellation is limited to a signup on this canonical event. */
  eventId?: string;
  /** IANA timezone from a validated canonical event. */
  timeZone?: string;
  /** Internal caller policy only; mobile has historically allowed past-shift cancellation. */
  allowPastCancellation?: boolean;
  /** Internal caller policy for null capacity; null is unlimited, omitted is canonical six. */
  nullCapacity?: number | null;
}): Promise<CancelResult> {
  const { db, orgId, signupId, userId, eventId } = input;

  try {
    // Load signup to verify ownership + org scope
    const signup = await db.query.shiftSignups.findFirst({
      where: and(eq(shiftSignups.id, signupId), eq(shiftSignups.orgId, orgId)),
      columns: { id: true, userId: true, shiftId: true, eventId: true },
    });
    if (!signup) return { ok: false, code: "signup_not_found", error: "Signup not found" };
    if (eventId && signup.eventId && signup.eventId !== eventId)
      return { ok: false, code: "signup_not_found", error: "Signup not found" };

    return await db.transaction<CancelResult>(async (tx) => {
      // Coordinate cancellation/promotion with capacity checks in every signup path.
      const [shift] = await lockShiftRows(tx, orgId, [signup.shiftId]);
      if (!shift) return { ok: false, code: "signup_not_found", error: "Signup not found" };
      if (eventId && shift.event_id !== eventId)
        return { ok: false, code: "signup_not_found", error: "Signup not found" };
      const event = shift.event_id ? await loadShiftEvent(tx, orgId, shift.event_id) : undefined;
      if (event?.access === "hidden") return { ok: false, code: "signup_not_found", error: "Signup not found" };
      if (event?.access === "read_only") return EVENT_READ_ONLY;
      // Ownership is answered only after visibility, so a draft event's signup is indistinguishable from none.
      if (signup.userId !== userId)
        return { ok: false, code: "not_your_signup", error: "Cannot cancel another member's signup" };
      // A concurrent cancellation may have removed this row while waiting for the shift lock.
      const current = await tx.query.shiftSignups.findFirst({
        where: and(
          eq(shiftSignups.id, signupId),
          eq(shiftSignups.orgId, orgId),
          eq(shiftSignups.shiftId, signup.shiftId),
          eq(shiftSignups.userId, userId),
        ),
        columns: { id: true, canceledAt: true, waitlistedAt: true },
      });
      if (!current) return { ok: false, code: "signup_not_found", error: "Signup not found" };
      // An event shift runs on its event's clock even when the caller passes no timezone.
      const timeZone = input.timeZone ?? event?.timeZone;
      const started = hasShiftStarted({ shiftDate: shift.shift_date, startTime: shift.start_time, timeZone });
      if (started && !input.allowPastCancellation)
        return { ok: false, code: "shift_already_started", error: "Cannot cancel after shift has started" };
      const removed = await tx
        .delete(shiftSignups)
        .where(
          and(
            eq(shiftSignups.id, signupId),
            eq(shiftSignups.orgId, orgId),
            eq(shiftSignups.userId, userId),
            eq(shiftSignups.shiftId, signup.shiftId),
          ),
        )
        .returning({ id: shiftSignups.id });
      if (!removed.length) return { ok: false, code: "signup_not_found", error: "Signup not found" };
      // Past shifts must not acquire new participants; historical/queued rows free no slot.
      if (started || current.canceledAt !== null || current.waitlistedAt !== null)
        return { ok: true, value: { canceled: true, promotedSignupId: null } };
      const promoted = await promoteShiftWaitlist(tx, orgId, signup.shiftId, {
        nullCapacity: input.nullCapacity,
        timeZone,
      });
      const promotedSignupId = promoted[0] ?? null;
      return { ok: true, value: { canceled: true, promotedSignupId } };
    });
  } catch (err) {
    logError(err, { action: "shifts/cancel", extra: { orgId, signupId, userId } });
    return { ok: false, code: "internal", error: "Failed to cancel shift signup" };
  }
}
