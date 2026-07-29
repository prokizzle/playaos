import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, shiftSignups, shifts } from "@playa-os/db/schema";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { fromZonedTime } from "date-fns-tz";
import { and, count, eq, isNull, sql } from "drizzle-orm";

import { getActiveYear } from "../queries/active-year";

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

export const SHIFT_TIMEZONE = "America/Los_Angeles";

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
  /**
   * Signup role, constrained by `shift_signups_role_check`. Omitted by the member and REST
   * surfaces, which take the column default (`volunteer`); the MCP tool passes it through.
   */
  role?: string;
}

/**
 * Sign a member up for a shift, enforcing every guard against the TARGET member.
 *
 * Guards, in order:
 *  1. an active camp year exists
 *  2. the target profile exists in this org and is `active` (ForbiddenError if not)
 *  3. the shift exists in this org, in the active year, and is published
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
  const { orgId, targetProfileId, actorProfileId, shiftId, role } = input;

  const activeYear = await getActiveYear(orgId);
  if (!activeYear) throw new ValidationError("No active camp year");

  const [profile, campYear] = await Promise.all([
    dbAdmin.query.profiles.findFirst({
      columns: { id: true, status: true },
      where: and(eq(profiles.id, targetProfileId), eq(profiles.orgId, orgId)),
    }),
    dbAdmin.query.memberCampYears.findFirst({
      columns: { arrivalDate: true, departureDate: true },
      where: and(
        eq(memberCampYears.userId, targetProfileId),
        eq(memberCampYears.year, activeYear.year),
        eq(memberCampYears.orgId, orgId),
      ),
    }),
  ]);

  if (!profile) throw new NotFoundError("Profile");
  // ForbiddenError, not ValidationError: the request is well-formed, the member just
  // isn't permitted. This also keeps the REST route's historical 403 without matching on
  // a message string.
  if (profile.status !== "active") throw new ForbiddenError("Only active members can sign up for shifts");

  const shift = await dbAdmin.query.shifts.findFirst({
    columns: { id: true, shiftDate: true, maxSlots: true, isPublished: true },
    where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId), eq(shifts.year, activeYear.year)),
  });
  if (!shift?.isPublished) throw new NotFoundError("Shift");

  const today = new Date().toLocaleDateString("sv-SE", { timeZone: SHIFT_TIMEZONE });
  if (shift.shiftDate < today) throw new ValidationError("This shift has already started");

  const existing = await dbAdmin.query.shiftSignups.findFirst({
    columns: { id: true },
    where: and(
      eq(shiftSignups.shiftId, shiftId),
      eq(shiftSignups.userId, targetProfileId),
      eq(shiftSignups.orgId, orgId),
    ),
  });
  if (existing) throw new ConflictError("Already signed up for this shift");

  if (!isEligibleForShiftDate(shift.shiftDate, campYear?.arrivalDate ?? null, campYear?.departureDate ?? null)) {
    throw new ValidationError("This shift is outside the member's attendance dates");
  }

  return dbAdmin.transaction(async (tx) => {
    // Serialize capacity checks for this shift so concurrent requests cannot both claim
    // the last slot.
    const [lockedShift] = await tx.execute<{
      max_slots: number | null;
      is_published: boolean;
      shift_date: string;
      start_time: string | null;
      year: number;
    }>(
      sql`select ${shifts.maxSlots}, ${shifts.isPublished}, ${shifts.shiftDate}, ${shifts.startTime}, ${shifts.year} from ${shifts} where ${shifts.id} = ${shiftId} and ${shifts.orgId} = ${orgId} for update`,
    );

    if (!lockedShift?.is_published || lockedShift.year !== activeYear.year) throw new NotFoundError("Shift");

    const lockedNow = new Date();
    const lockedToday = lockedNow.toLocaleDateString("sv-SE", { timeZone: SHIFT_TIMEZONE });
    if (lockedShift.shift_date < lockedToday) throw new ValidationError("This shift has already started");
    if (lockedShift.start_time) {
      const shiftStart = fromZonedTime(`${lockedShift.shift_date}T${lockedShift.start_time}`, SHIFT_TIMEZONE);
      if (lockedNow >= shiftStart) throw new ValidationError("This shift has already started");
    }

    if (
      !isEligibleForShiftDate(lockedShift.shift_date, campYear?.arrivalDate ?? null, campYear?.departureDate ?? null)
    ) {
      throw new ValidationError("This shift is outside the member's attendance dates");
    }

    const lockedExisting = await tx.query.shiftSignups.findFirst({
      columns: { id: true },
      where: and(
        eq(shiftSignups.shiftId, shiftId),
        eq(shiftSignups.userId, targetProfileId),
        eq(shiftSignups.orgId, orgId),
      ),
    });
    if (lockedExisting) throw new ConflictError("Already signed up for this shift");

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
      if (Number(countRow?.cnt ?? 0) >= maxSlots) throw new ConflictError("This shift is full");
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
      })
      // Returned so callers that need the row (the MCP tool answers with it) do not have to
      // re-query. Portal callers ignore it.
      .returning({ id: shiftSignups.id });

    if (!created) throw new ConflictError("Failed to sign up for this shift");
    return created;
  });
}
