import type { DbSchema } from "@playa-os/db/client";
import { shiftSignups, shifts } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { fromZonedTime } from "date-fns-tz";
import { and, asc, eq, isNull, not, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

type Db = PostgresJsDatabase<DbSchema>;
const SHIFT_TIMEZONE = "America/Los_Angeles";

type SignupErrorCode = "shift_not_found" | "not_published" | "already_started" | "already_signed_up" | "internal";

type CancelErrorCode = "signup_not_found" | "not_your_signup" | "shift_already_started" | "internal";

type SignupResult =
  | { ok: true; value: { signupId: string; waitlisted: boolean } }
  | { ok: false; code: SignupErrorCode; error: string };
type CancelResult =
  | { ok: true; value: { canceled: true; promotedSignupId: string | null } }
  | { ok: false; code: CancelErrorCode; error: string };

/**
 * Sign up for a shift. All 4 behavioral gates:
 * 1. Capacity — if at maxSlots, signup goes to waitlist (waitlisted_at = now)
 * 2. Unique — UNIQUE(shiftId, userId) prevents double-signup
 * 3. Published-only — rejects unpublished shifts
 * 4. Time windows — rejects past-start shifts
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
      columns: { id: true, isPublished: true, startTime: true, maxSlots: true, shiftDate: true },
    });
    if (!shift) return { ok: false, code: "shift_not_found", error: "Shift not found" };
    if (!shift.isPublished) return { ok: false, code: "not_published", error: "Shift is not published" };

    const now = new Date();
    const today = now.toLocaleDateString("sv-SE", { timeZone: SHIFT_TIMEZONE });
    if (shift.shiftDate < today) return { ok: false, code: "already_started", error: "Shift has already started" };
    if (shift.startTime) {
      const shiftStart = fromZonedTime(`${shift.shiftDate}T${shift.startTime}`, SHIFT_TIMEZONE);
      if (now >= shiftStart) return { ok: false, code: "already_started", error: "Shift has already started" };
    }

    const signupId = crypto.randomUUID();

    // Lock the shift row while checking capacity and inserting so concurrent signups serialize.
    const transactionResult = await db.transaction<SignupResult | null>(async (tx) => {
      const [lockedShift] = await tx.execute<{
        max_slots: number | null;
        is_published: boolean;
        shift_date: string;
        start_time: string | null;
      }>(
        sql`select ${shifts.maxSlots}, ${shifts.isPublished}, ${shifts.shiftDate}, ${shifts.startTime} from ${shifts} where ${shifts.id} = ${shiftId} and ${shifts.orgId} = ${orgId} for update`,
      );
      if (!lockedShift) return { ok: false, code: "shift_not_found", error: "Shift not found" };
      if (!lockedShift.is_published) return { ok: false, code: "not_published", error: "Shift is not published" };
      const lockedNow = new Date();
      const lockedToday = lockedNow.toLocaleDateString("sv-SE", { timeZone: SHIFT_TIMEZONE });
      if (lockedShift.shift_date < lockedToday)
        return { ok: false, code: "already_started", error: "Shift has already started" };
      if (lockedShift.start_time) {
        const shiftStart = fromZonedTime(`${lockedShift.shift_date}T${lockedShift.start_time}`, SHIFT_TIMEZONE);
        if (lockedNow >= shiftStart) return { ok: false, code: "already_started", error: "Shift has already started" };
      }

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
      const atCapacity = activeCount[0].count >= (lockedShift.max_slots ?? 6);

      // Gate 2: insert with ON CONFLICT to enforce UNIQUE(shiftId, userId)
      await tx
        .insert(shiftSignups)
        .values({
          id: signupId,
          shiftId,
          userId,
          orgId,
          role: role ?? "volunteer",
          ...(atCapacity ? { waitlistedAt: new Date().toISOString() } : {}),
        })
        .onConflictDoNothing({ target: [shiftSignups.shiftId, shiftSignups.userId] });

      return null;
    });
    if (transactionResult) return transactionResult;

    // Verify insert actually happened (onConflictDoNothing returns zero rows on conflict)
    const inserted = await db.query.shiftSignups.findFirst({
      where: and(eq(shiftSignups.id, signupId), eq(shiftSignups.orgId, orgId)),
      columns: { id: true, waitlistedAt: true },
    });
    if (!inserted) return { ok: false, code: "already_signed_up", error: "Already signed up for this shift" };

    return { ok: true, value: { signupId: inserted.id, waitlisted: inserted.waitlistedAt !== null } };
  } catch (err) {
    logError(err, { action: "shifts/signup", extra: { orgId, shiftId, userId } });
    return { ok: false, code: "internal", error: "Failed to sign up for shift" };
  }
}

/**
 * Cancel a shift signup. Gate 4b: can't cancel after the shift starts.
 * Gate 3 (waitlist auto-promotion): if there's a waitlisted signup for this
 * shift, the earliest waitlisted user is promoted (waitlisted_at cleared).
 */
export async function cancelShiftSignup(input: {
  db: Db;
  orgId: string;
  signupId: string;
  userId: string;
}): Promise<CancelResult> {
  const { db, orgId, signupId, userId } = input;

  try {
    // Load signup to verify ownership + org scope
    const signup = await db.query.shiftSignups.findFirst({
      where: and(eq(shiftSignups.id, signupId), eq(shiftSignups.orgId, orgId)),
      columns: { id: true, userId: true, shiftId: true },
    });
    if (!signup) return { ok: false, code: "signup_not_found", error: "Signup not found" };
    if (signup.userId !== userId)
      return { ok: false, code: "not_your_signup", error: "Cannot cancel another member's signup" };

    // Gate 4b: can't cancel after shift starts
    const shift = await db.query.shifts.findFirst({
      where: and(eq(shifts.id, signup.shiftId), eq(shifts.orgId, orgId)),
      columns: { startTime: true, shiftDate: true },
    });
    if (shift?.startTime) {
      const shiftStart = new Date(`${shift.shiftDate}T${shift.startTime}`);
      if (new Date() >= shiftStart)
        return { ok: false, code: "shift_already_started", error: "Cannot cancel after shift has started" };
    }

    // Delete the signup
    await db.delete(shiftSignups).where(and(eq(shiftSignups.id, signupId), eq(shiftSignups.orgId, orgId)));

    // Gate 3: promote the earliest waitlisted signup (must be waitlisted, not canceled)
    const waitlisted = await db.query.shiftSignups.findFirst({
      where: and(
        eq(shiftSignups.shiftId, signup.shiftId),
        eq(shiftSignups.orgId, orgId),
        isNull(shiftSignups.canceledAt),
        not(isNull(shiftSignups.waitlistedAt)),
      ),
      orderBy: asc(shiftSignups.waitlistedAt),
      columns: { id: true },
    });
    let promotedSignupId: string | null = null;
    if (waitlisted) {
      await db.update(shiftSignups).set({ waitlistedAt: null }).where(eq(shiftSignups.id, waitlisted.id));
      promotedSignupId = waitlisted.id;
    }

    return { ok: true, value: { canceled: true, promotedSignupId } };
  } catch (err) {
    logError(err, { action: "shifts/cancel", extra: { orgId, signupId, userId } });
    return { ok: false, code: "internal", error: "Failed to cancel shift signup" };
  }
}
