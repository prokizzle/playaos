import { hasShiftStarted, lockShiftForSignup, promoteShiftWaitlist, SHIFT_TIMEZONE } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { and, asc, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";

import { ShiftAdminOperationError } from "./admin-operations";
import { loadShiftEventWriteAccess, participationFromLocked, SHIFT_EVENT_READ_ONLY } from "./event-participation";
import { checkEventShiftGates } from "./event-shift-gates";
import { type ShiftScope, shiftScopeWhere } from "./scope";
import { getShiftScopeTravel } from "./scope-travel";
import { cancelShiftSignup, isNotParticipantError } from "./signup";

const OUTSIDE_YOUR_DATES = "Shift is outside your attendance dates";

/** A member tried to take an event-tagged shift without participating in that event. */
export class ShiftNotParticipantError extends Error {
  constructor(message = "Event participation is required to sign up for this shift") {
    super(message);
    this.name = "ShiftNotParticipantError";
  }
}

/** A member tried to sign up for or cancel a shift on an archived event (ADR-128: read-only). */
export class ShiftEventReadOnlyError extends Error {
  constructor(message = SHIFT_EVENT_READ_ONLY) {
    super(message);
    this.name = "ShiftEventReadOnlyError";
  }
}

/** A member tried to take an event's shift while the event's shift scheduling is off. */
export class ShiftSchedulingDisabledError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShiftSchedulingDisabledError";
  }
}

/**
 * Which shifts a mobile read covers. Required: the caller resolves it, and this module never
 * reads the active year (playa-0i3qp.11.70).
 *
 * A `ShiftScope` (the API route, ADR-132) reads that event's shifts or that year's untagged
 * shifts. A bare `number` keeps the legacy whole-year read for the annual mobile dashboard.
 */
export type MobileShiftScope = number | ShiftScope;

function resolveMobileRead(scope: MobileShiftScope) {
  if (typeof scope === "object") return { scope, where: shiftScopeWhere(scope) };
  return { scope: { year: scope }, where: eq(shifts.year, scope) };
}

export async function getMobileShifts(
  orgId: string,
  profileId: string,
  type: "available" | "my-shifts",
  date: string,
  scope: MobileShiftScope,
) {
  const read = resolveMobileRead(scope);
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)),
  });
  if (!profile) throw new ShiftAdminOperationError("not_found", "Profile not found");
  const travel = await getShiftScopeTravel(orgId, profileId, read.scope);
  const rows = await dbAdmin
    .select({
      id: shifts.id,
      date: shifts.shiftDate,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      maxSlots: shifts.maxSlots,
      type: { id: shiftTypes.id, name: shiftTypes.name, description: shiftTypes.description },
    })
    .from(shifts)
    .innerJoin(shiftTypes, and(eq(shiftTypes.id, shifts.shiftTypeId), eq(shiftTypes.orgId, orgId)))
    .where(and(eq(shifts.orgId, orgId), eq(shifts.isPublished, true), gte(shifts.shiftDate, date), read.where))
    .orderBy(asc(shifts.shiftDate), asc(shifts.startTime));
  const signups = rows.length
    ? await dbAdmin
        .select()
        .from(shiftSignups)
        .where(
          and(
            eq(shiftSignups.orgId, orgId),
            isNull(shiftSignups.canceledAt),
            isNull(shiftSignups.waitlistedAt),
            inArray(
              shiftSignups.shiftId,
              rows.map((row) => row.id),
            ),
          ),
        )
    : [];
  return {
    shifts: rows.flatMap((row) => {
      const mine = signups.find((signup) => signup.shiftId === row.id && signup.userId === profileId);
      if (type === "my-shifts" && !mine) return [];
      const currentSignups = signups.filter((signup) => signup.shiftId === row.id).length;
      const maxSlots = row.maxSlots ?? 2;
      return [
        {
          ...row,
          maxSlots,
          currentSignups,
          isFull: currentSignups >= maxSlots,
          isSignedUp: !!mine,
          isEligible:
            profile.status === "active" &&
            travel.participates &&
            (!travel.arrivalDate ||
              !travel.departureDate ||
              (row.date >= travel.arrivalDate && row.date <= travel.departureDate)),
          ...(mine ? { signupId: mine.id, signupStatus: mine.status } : {}),
        },
      ];
    }),
    profile: {
      arrivalDate: travel.arrivalDate,
      departureDate: travel.departureDate,
      status: profile.status,
    },
  };
}
export async function runMemberShiftAction(
  orgId: string,
  profileId: string,
  operation: { action: "signup"; shiftId: string } | { action: "cancel"; signupId: string },
) {
  if (operation.action === "cancel") {
    const result = await cancelShiftSignup({
      db: dbAdmin,
      orgId,
      userId: profileId,
      signupId: operation.signupId,
      allowPastCancellation: true,
      nullCapacity: 2,
    });
    if (!result.ok) {
      if (result.code === "signup_not_found" || result.code === "not_your_signup")
        throw new ShiftAdminOperationError("not_found", "Signup not found");
      if (result.code === "event_read_only") throw new ShiftEventReadOnlyError();
      throw new Error(result.error);
    }
    return { success: true as const };
  }
  const denial = await signUpInTransaction(orgId, profileId, operation.shiftId).catch((error: unknown) => {
    // An event-tagged shift needs the member's participation row (composite FK); without it
    // the insert raises 23503. That is a permission outcome, not a server error.
    if (isNotParticipantError(error)) throw new ShiftNotParticipantError();
    throw error;
  });
  if (denial) throw denial;
  return { success: true as const };
}

function signUpInTransaction(orgId: string, profileId: string, shiftId: string) {
  return dbAdmin.transaction(async (tx) => {
    const profile = await tx.query.profiles.findFirst({
      where: and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)),
    });
    if (!profile) throw new ShiftAdminOperationError("not_found", "Profile not found");
    if (profile.status !== "active")
      throw new ShiftAdminOperationError("validation", "Only active members can sign up for shifts");
    // Serialize capacity checks with all other API self-signups on the same shift. The member's
    // participation row is locked first (global order), so leaving the event cannot race this.
    const locked = await lockShiftForSignup(tx, orgId, shiftId, [profileId]);
    const row = locked?.shift;
    if (!row?.is_published) throw new ShiftAdminOperationError("not_found", "Shift not found");
    // ADR-128: a draft event's shift is answered like a foreign one; an archived event is read-only.
    const access = row.event_id ? await loadShiftEventWriteAccess(tx, orgId, row.event_id) : "open";
    if (access === "hidden") throw new ShiftAdminOperationError("not_found", "Shift not found");
    if (access === "read_only") throw new ShiftEventReadOnlyError();
    // Event-tagged shifts (ADR-132): same participant rule and travel source as the GET
    // `isEligible` flag, so read and write agree. Annual shifts keep the camp-year row.
    const eventParticipation = row.event_id ? participationFromLocked(locked?.participations.get(profileId)) : null;
    if (eventParticipation && !eventParticipation.participates) throw new ShiftNotParticipantError();
    // The event path's feature and travel gates (playa-0i3qp.11.70), on the locked participation.
    if (row.event_id && eventParticipation) {
      const gate = await checkEventShiftGates(tx, orgId, row.event_id, eventParticipation, row.shift_date);
      if (gate?.code === "feature_disabled") throw new ShiftSchedulingDisabledError(gate.error);
      // Mobile keeps its own wording for the travel window, shared with the annual check below.
      if (gate)
        throw new ShiftAdminOperationError(
          "validation",
          gate.code === "outside_attendance" ? OUTSIDE_YOUR_DATES : gate.error,
        );
    }
    const timeZone = locked?.eventTimeZone ?? SHIFT_TIMEZONE;
    if (hasShiftStarted({ shiftDate: row.shift_date, startTime: row.start_time, timeZone }))
      throw new ShiftAdminOperationError("validation", "This shift has already started");
    await promoteShiftWaitlist(tx, orgId, row.id, { nullCapacity: 2, timeZone: locked?.eventTimeZone ?? undefined });
    const queued = await tx.query.shiftSignups.findFirst({
      columns: { userId: true },
      where: and(
        eq(shiftSignups.orgId, orgId),
        eq(shiftSignups.shiftId, row.id),
        isNull(shiftSignups.canceledAt),
        isNotNull(shiftSignups.waitlistedAt),
      ),
    });
    if (queued)
      return new ShiftAdminOperationError(
        "conflict",
        queued.userId === profileId ? "Already signed up for this shift" : "This shift has a waitlist",
      );
    const signups = await tx
      .select()
      .from(shiftSignups)
      .where(
        and(
          eq(shiftSignups.orgId, orgId),
          eq(shiftSignups.shiftId, row.id),
          isNull(shiftSignups.canceledAt),
          isNull(shiftSignups.waitlistedAt),
        ),
      );
    if (signups.length >= (row.max_slots ?? 2)) return new ShiftAdminOperationError("conflict", "Shift is full");
    const travel =
      eventParticipation ??
      (await tx.query.memberCampYears.findFirst({
        where: and(
          eq(memberCampYears.orgId, orgId),
          eq(memberCampYears.userId, profileId),
          eq(memberCampYears.year, row.year),
        ),
      }));
    if (
      travel?.arrivalDate &&
      travel.departureDate &&
      (row.shift_date < travel.arrivalDate || row.shift_date > travel.departureDate)
    )
      return new ShiftAdminOperationError("validation", OUTSIDE_YOUR_DATES);
    if (signups.some((signup) => signup.userId === profileId))
      return new ShiftAdminOperationError("conflict", "Already signed up for this shift");
    const inserted = await tx
      .insert(shiftSignups)
      .values({ orgId, shiftId: row.id, userId: profileId, signedUpByUserId: profileId, status: "signed_up" })
      .onConflictDoUpdate({
        target: [shiftSignups.shiftId, shiftSignups.userId],
        set: {
          canceledAt: null,
          waitlistedAt: null,
          status: "signed_up",
          signedUpByUserId: profileId,
          forceAssigned: false,
        },
        setWhere: and(
          eq(shiftSignups.orgId, orgId),
          eq(shiftSignups.shiftId, row.id),
          eq(shiftSignups.userId, profileId),
          isNotNull(shiftSignups.canceledAt),
        ),
      })
      .returning({ id: shiftSignups.id });
    if (!inserted.length) return new ShiftAdminOperationError("conflict", "Already signed up for this shift");
  });
}
