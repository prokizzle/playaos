import { isEventFeatureEnabled } from "@playa-os/casl/features";
import { hasShiftStarted, lockShiftForSignup, promoteShiftWaitlist, SHIFT_TIMEZONE } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { events, memberCampYears, organizations, profiles, shiftSignups, shifts } from "@playa-os/db/schema";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { and, count, eq, isNotNull, isNull } from "drizzle-orm";

import { getActiveYear } from "../queries/active-year";
import {
  loadShiftEventParticipation,
  loadShiftEventWriteAccess,
  participationFromLocked,
  SHIFT_EVENT_READ_ONLY,
} from "./event-participation";

/**
 * The single shift-signup guard (PLA-979).
 *
 * Signup existed in three near-identical inlined copies — the member server action, the
 * member REST route, and a weaker helper backing the MCP tool — plus a fourth variant
 * for the admin assignment path. `isEligibleForShiftDate` was copy-pasted verbatim three
 * times, with a comment in one copy admitting it mirrored another.
 *
 * The reason none of them could be reused for on-behalf signup (PLA-972) is structural:
 * each used a single `userId` as BOTH the authorization subject (whose status and
 * arrival/departure window are checked) and the row owner. This module separates them:
 *
 *   targetProfileId — whose eligibility is checked, and who gets the signup row
 *   actorProfileId  — who performed the action, recorded in `signed_up_by_user_id`
 *
 * For self-signup the two are the same id. For a group leader acting on behalf of a
 * member they differ — and, critically, every guard still runs against the TARGET, so a
 * leader cannot bypass capacity or the member's own attendance window.
 *
 * This module does NOT decide whether the actor MAY act for the target. That is the
 * caller's job (`assertLeadsGroupContaining` for leaders, `requireAdminContext` for
 * admins) — mixing relationship authorization in here would make the guard mean
 * different things to different callers.
 */

export { SHIFT_TIMEZONE };

/** Refusal for a member who is not a participant of the shift's event (ADR-132). */
const PARTICIPATION_REQUIRED = "Event participation is required to sign up for shifts";

/**
 * A shift date is eligible when it falls within the member's arrival/departure window
 * (inclusive). An absent window means no constraint.
 *
 * Single definition — this was previously duplicated verbatim across the server action,
 * the REST route, and the member shifts page.
 */
export function isEligibleForShiftDate(
  shiftDate: string,
  arrivalDate: string | null,
  departureDate: string | null,
): boolean {
  if (!arrivalDate && !departureDate) return true;
  const date = new Date(shiftDate);
  if (arrivalDate && date < new Date(arrivalDate)) return false;
  if (departureDate && date > new Date(departureDate)) return false;
  return true;
}

export interface SignUpForShiftInput {
  orgId: string;
  /** Whose eligibility is checked and who the signup belongs to. */
  targetProfileId: string;
  /**
   * Who performed the signup — recorded in `signed_up_by_user_id`. Same as the target for
   * self-signup; the leader's id for on-behalf signup.
   *
   * `null` when there is no member actor at all: an org-level API key (the MCP surface)
   * carries an org and scopes but no profile, so attributing the signup to a person would
   * be a fabrication. The column is nullable for exactly this case.
   */
  actorProfileId: string | null;
  shiftId: string;
  /** When set, all reads and the created signup are bound to this canonical event. */
  eventId?: string;
  /** IANA timezone from a validated canonical event. */
  timeZone?: string;
  /**
   * Signup role, constrained by `shift_signups_role_check`. Omitted by the member and REST
   * surfaces, which take the column default (`volunteer`); the MCP tool passes it through.
   */
  role?: string;
}

type FeatureOrg = Pick<typeof organizations.$inferSelect, "features" | "preset">;
type FeatureEvent = Pick<typeof events.$inferSelect, "preset" | "featureOverrides">;

/**
 * Whether a shift signup for this event needs the member's arrival and departure dates: the
 * event's effective ShelterManagement feature. The annual path (no event) never requires them.
 * The signup guard enforces it, and the member shifts list reports it as eligibility, so both
 * read this one rule.
 */
export function requiresEventAttendanceWindow(
  org: FeatureOrg | null | undefined,
  event: FeatureEvent | null | undefined,
): boolean {
  if (!org || !event) return false;
  return isEventFeatureEnabled({
    orgFeatures: org.features as Record<string, unknown> | null,
    orgPreset: org.preset,
    eventPreset: event.preset,
    eventOverrides: event.featureOverrides,
    feature: "ShelterManagement",
  });
}

/** Both travel dates are set. */
export function hasAttendanceWindow(
  window: { arrivalDate: string | null; departureDate: string | null } | null | undefined,
): boolean {
  return !!window?.arrivalDate && !!window.departureDate;
}

/** `requiresEventAttendanceWindow` for an event in this org, loaded by id. */
export async function loadEventAttendanceWindowRequirement(orgId: string, eventId: string): Promise<boolean> {
  const [event, org] = await Promise.all([
    dbAdmin.query.events.findFirst({
      columns: { preset: true, featureOverrides: true },
      where: and(eq(events.id, eventId), eq(events.orgId, orgId)),
    }),
    dbAdmin.query.organizations.findFirst({
      columns: { features: true, preset: true },
      where: eq(organizations.id, orgId),
    }),
  ]);
  return requiresEventAttendanceWindow(org, event);
}

/**
 * Sign a member up for a shift, enforcing every guard against the TARGET member.
 *
 * Guards, in order:
 *  1. an active camp year exists
 *  2. the target profile exists in this org and is `active` (ForbiddenError if not)
 *  3. the shift exists in this org, in the active year, and is published
 *  3a. an event-tagged shift requires the target to participate in that event — on the
 *      annual path too, which only scopes by year (ADR-132)
 *  4. the shift has not already started
 *  5. the target is not already signed up
 *  6. the shift date falls inside the target's attendance window
 *  7. capacity, re-checked under `FOR UPDATE`
 *
 * Returns the created signup id.
 *
 * The pre-transaction checks exist to fail fast with a specific message; the ones that
 * can race (start time, duplicate, capacity) are re-run inside the transaction against
 * the locked row, which is what actually enforces them.
 */
export async function signUpMemberForShift(input: SignUpForShiftInput): Promise<{ id: string }> {
  const { orgId, targetProfileId, actorProfileId, shiftId, role, eventId, timeZone } = input;

  const activeYear = eventId ? undefined : await getActiveYear(orgId);
  if (!eventId && !activeYear) throw new ValidationError("No active camp year");

  const [profile, eventParticipation, campYear, event, org] = await Promise.all([
    dbAdmin.query.profiles.findFirst({
      columns: { id: true, status: true },
      where: and(eq(profiles.id, targetProfileId), eq(profiles.orgId, orgId)),
    }),
    eventId ? loadShiftEventParticipation(dbAdmin, orgId, eventId, targetProfileId) : Promise.resolve(null),
    !eventId && activeYear
      ? dbAdmin.query.memberCampYears.findFirst({
          columns: { arrivalDate: true, departureDate: true },
          where: and(
            eq(memberCampYears.userId, targetProfileId),
            eq(memberCampYears.year, activeYear.year),
            eq(memberCampYears.orgId, orgId),
          ),
        })
      : Promise.resolve(null),
    eventId
      ? dbAdmin.query.events.findFirst({ where: and(eq(events.id, eventId), eq(events.orgId, orgId)) })
      : Promise.resolve(null),
    eventId ? dbAdmin.query.organizations.findFirst({ where: eq(organizations.id, orgId) }) : Promise.resolve(null),
  ]);

  if (!profile) throw new NotFoundError("Profile");
  // ADR-128: a draft event is admin-only, so it is answered like a foreign event; an archived
  // event is read-only. Checked before participation so a 403 cannot confirm a draft exists.
  if (eventId && event?.status !== "published") {
    if (event?.status === "archived") throw new ForbiddenError(SHIFT_EVENT_READ_ONLY);
    throw new NotFoundError("Event");
  }
  // ForbiddenError, not ValidationError: the request is well-formed, the member just
  // isn't permitted. This also keeps the REST route's historical 403 without matching on
  // a message string.
  if (profile.status !== "active") throw new ForbiddenError("Only active members can sign up for shifts");
  if (eventId && !eventParticipation?.participates) throw new ForbiddenError(PARTICIPATION_REQUIRED);
  if (
    event &&
    org &&
    !isEventFeatureEnabled({
      orgFeatures: org.features as Record<string, unknown> | null,
      orgPreset: org.preset,
      eventPreset: event.preset,
      eventOverrides: event.featureOverrides,
      feature: "ShiftScheduling",
    })
  )
    throw new ForbiddenError("Shift scheduling is disabled for this event");

  if (requiresEventAttendanceWindow(org, event) && !hasAttendanceWindow(eventParticipation)) {
    throw new ValidationError("Add your event arrival and departure dates before signing up for shifts");
  }

  const shiftWhere = eventId
    ? and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId), eq(shifts.eventId, eventId))
    : activeYear
      ? and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId), eq(shifts.year, activeYear.year))
      : undefined;
  if (!shiftWhere) throw new ValidationError("No active camp year");

  const shift = await dbAdmin.query.shifts.findFirst({
    columns: { id: true, shiftDate: true, maxSlots: true, isPublished: true, eventId: true },
    where: shiftWhere,
  });
  if (!shift?.isPublished) throw new NotFoundError("Shift");

  // The annual path scopes by year only, so it can reach an event-tagged shift. The DB
  // trigger copies the shift's event_id onto the signup and the participation FK only
  // proves a row exists — neither enforces the participant rule, so apply it here.
  const taggedAccess =
    !eventId && shift.eventId ? await loadShiftEventWriteAccess(dbAdmin, orgId, shift.eventId) : null;
  if (taggedAccess === "hidden") throw new NotFoundError("Shift");
  if (taggedAccess === "read_only") throw new ForbiddenError(SHIFT_EVENT_READ_ONLY);
  const taggedParticipation =
    !eventId && shift.eventId
      ? await loadShiftEventParticipation(dbAdmin, orgId, shift.eventId, targetProfileId)
      : null;
  if (taggedParticipation && !taggedParticipation.participates) throw new ForbiddenError(PARTICIPATION_REQUIRED);

  const existing = await dbAdmin.query.shiftSignups.findFirst({
    columns: { id: true },
    where: and(
      eq(shiftSignups.shiftId, shiftId),
      eq(shiftSignups.userId, targetProfileId),
      eq(shiftSignups.orgId, orgId),
    ),
  });
  if (existing) throw new ConflictError("Already signed up for this shift");

  const attendance = eventId ? eventParticipation : (taggedParticipation ?? campYear);
  if (!isEligibleForShiftDate(shift.shiftDate, attendance?.arrivalDate ?? null, attendance?.departureDate ?? null)) {
    throw new ValidationError("This shift is outside the member's attendance dates");
  }

  const result = await dbAdmin.transaction(async (tx) => {
    // Serialize capacity checks for this shift so concurrent requests cannot both claim
    // the last slot. The target's participation row is locked FOR SHARE first, the global
    // order, so leaving the event neither deadlocks with nor slips past this insert.
    const locked = await lockShiftForSignup(tx, orgId, shiftId, [targetProfileId], {
      actorProfileIds: actorProfileId ? [actorProfileId] : [],
    });
    const lockedShift = locked?.shift;
    const outsideScope = eventId
      ? lockedShift?.event_id !== eventId
      : !activeYear || lockedShift?.year !== activeYear.year;
    if (!lockedShift?.is_published || outsideScope) throw new NotFoundError("Shift");
    // Authoritative lifecycle check: the event may have been unpublished or archived since the
    // pre-check, and the annual path may reach an event-tagged shift.
    if (lockedShift.event_id) {
      const access = await loadShiftEventWriteAccess(tx, orgId, lockedShift.event_id);
      if (access === "hidden") return new NotFoundError("Shift");
      if (access === "read_only") return new ForbiddenError(SHIFT_EVENT_READ_ONLY);
    }
    // An annual-path caller passes no timezone; a tagged shift still runs on its event's clock.
    const lockedTimeZone = timeZone ?? locked?.eventTimeZone ?? SHIFT_TIMEZONE;
    if (
      hasShiftStarted({
        shiftDate: lockedShift.shift_date,
        startTime: lockedShift.start_time,
        timeZone: lockedTimeZone,
      })
    )
      throw new ValidationError("This shift has already started");
    // Authoritative participant check against the locked participation row: the member may
    // have left the event since the pre-check, and the annual path may reach a tagged shift.
    let lockedAttendance = attendance;
    if (lockedShift.event_id) {
      const participation = participationFromLocked(locked?.participations.get(targetProfileId));
      if (!participation.participates) return new ForbiddenError(PARTICIPATION_REQUIRED);
      lockedAttendance = participation;
    }
    await promoteShiftWaitlist(tx, orgId, shiftId, { nullCapacity: null, timeZone: lockedTimeZone });
    if (
      !isEligibleForShiftDate(
        lockedShift.shift_date,
        lockedAttendance?.arrivalDate ?? null,
        lockedAttendance?.departureDate ?? null,
      )
    ) {
      return new ValidationError("This shift is outside the member's attendance dates");
    }

    const lockedExisting = await tx.query.shiftSignups.findFirst({
      columns: { id: true },
      where: and(
        eq(shiftSignups.shiftId, shiftId),
        eq(shiftSignups.userId, targetProfileId),
        eq(shiftSignups.orgId, orgId),
      ),
    });
    if (lockedExisting) return new ConflictError("Already signed up for this shift");

    const queued = await tx.query.shiftSignups.findFirst({
      columns: { id: true },
      where: and(
        eq(shiftSignups.shiftId, shiftId),
        eq(shiftSignups.orgId, orgId),
        isNull(shiftSignups.canceledAt),
        isNotNull(shiftSignups.waitlistedAt),
      ),
    });
    if (queued) return new ConflictError("This shift has a waitlist");

    const maxSlots = lockedShift.max_slots ?? null;
    if (maxSlots != null) {
      // Canceled and waitlisted signups do not occupy a slot. Omitting these filters
      // overcounts and rejects while the shift still has room.
      const [countRow] = await tx
        .select({ cnt: count() })
        .from(shiftSignups)
        .where(
          and(
            eq(shiftSignups.shiftId, shiftId),
            eq(shiftSignups.orgId, orgId),
            isNull(shiftSignups.canceledAt),
            isNull(shiftSignups.waitlistedAt),
          ),
        );
      if (Number(countRow?.cnt ?? 0) >= maxSlots) return new ConflictError("This shift is full");
    }

    const [created] = await tx
      .insert(shiftSignups)
      .values({
        shiftId,
        userId: targetProfileId,
        signedUpByUserId: actorProfileId,
        // Matches the column default (`status text default 'signed_up'`). The legacy
        // db-package helper wrote "confirmed" instead, diverging from both the schema
        // default and every portal surface.
        status: "signed_up",
        ...(role ? { role } : {}),
        orgId,
        ...(eventId ? { eventId } : {}),
      })
      // Returned so callers that need the row (the MCP tool answers with it) do not have to
      // re-query. Portal callers ignore it.
      .returning({ id: shiftSignups.id });

    if (!created) return new ConflictError("Failed to sign up for this shift");
    return created;
  });
  if (result instanceof Error) throw result;
  return result;
}
