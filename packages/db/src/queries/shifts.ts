import { and, eq, gte, lte, type SQL } from "drizzle-orm";

import { db } from "../client";
import { shiftSignups, shifts } from "../schema/schema";

type ShiftFilters = {
  /** Filter by shift date range (inclusive). ISO date strings (YYYY-MM-DD). */
  fromDate?: string;
  toDate?: string;
  /** Filter to a specific year. */
  year?: number;
  /** Filter by shift type. */
  shiftTypeId?: string;
  /** Only return shifts that have been published to members. */
  publishedOnly?: boolean;
};

/** Roles allowed by the shift_signups_role_check DB constraint. */
export type ShiftSignupRole =
  | "lead"
  | "grill_master"
  | "batter_maker"
  | "fluffer"
  | "volunteer"
  | "water"
  | "pump_trucks"
  | "placement"
  | "power_hookup"
  | "burn_barrel"
  | "compost_recycling";

/**
 * List shifts with optional filters. Each shift includes its type and
 * an array of signups (id, userId, status, role) so callers can compute
 * counts or display assignees without a second query.
 */
export async function listShifts(orgId: string, filters: ShiftFilters = {}) {
  const conditions: SQL[] = [eq(shifts.orgId, orgId)];

  if (filters.fromDate !== undefined) conditions.push(gte(shifts.shiftDate, filters.fromDate));
  if (filters.toDate !== undefined) conditions.push(lte(shifts.shiftDate, filters.toDate));
  if (filters.year !== undefined) conditions.push(eq(shifts.year, filters.year));
  if (filters.shiftTypeId !== undefined) conditions.push(eq(shifts.shiftTypeId, filters.shiftTypeId));
  if (filters.publishedOnly) conditions.push(eq(shifts.isPublished, true));

  return db.query.shifts.findMany({
    where: and(...conditions),
    with: {
      shiftType: { columns: { id: true, name: true, description: true } },
      shiftSignups: {
        columns: { id: true, userId: true, status: true, role: true },
      },
    },
    orderBy: shifts.shiftDate,
  });
}

/**
 * Get a single shift by ID, including signups.
 */
export async function getShiftById(id: string, orgId: string) {
  return db.query.shifts.findFirst({
    where: and(eq(shifts.id, id), eq(shifts.orgId, orgId)),
    with: {
      shiftType: { columns: { id: true, name: true, description: true } },
      shiftSignups: {
        columns: { id: true, userId: true, status: true, role: true, forceAssigned: true },
      },
    },
  });
}

/**
 * Sign a member up for a shift atomically. Capacity and duplicate-signup
 * checks happen inside a transaction with `SELECT … FOR UPDATE` on the
 * shift row, so concurrent requests can't overbook or double-sign.
 *
 * Throws if the shift is full, the member is already signed up, or the
 * shift doesn't exist in this org.
 */
export async function signupForShift(input: {
  orgId: string;
  shiftId: string;
  userId: string;
  signedUpByUserId?: string;
  role?: ShiftSignupRole;
}): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    // Lock the shift row for the duration of this transaction so capacity
    // and duplicate checks are serialized with concurrent signups.
    const [shift] = await tx
      .select({ id: shifts.id, maxSlots: shifts.maxSlots })
      .from(shifts)
      .where(and(eq(shifts.id, input.shiftId), eq(shifts.orgId, input.orgId)))
      .for("update");

    if (!shift) throw new Error("Shift not found");

    // Count + duplicate check inside the same transaction (sees the locked state)
    const existing = await tx
      .select({ id: shiftSignups.id, userId: shiftSignups.userId })
      .from(shiftSignups)
      .where(and(eq(shiftSignups.shiftId, input.shiftId), eq(shiftSignups.orgId, input.orgId)));

    if (existing.some((s) => s.userId === input.userId)) {
      throw new Error("Member is already signed up for this shift");
    }

    if (shift.maxSlots != null && existing.length >= shift.maxSlots) {
      throw new Error("Shift is full");
    }

    const [row] = await tx
      .insert(shiftSignups)
      .values({
        shiftId: input.shiftId,
        userId: input.userId,
        signedUpByUserId: input.signedUpByUserId,
        role: input.role ?? "volunteer",
        status: "confirmed",
        orgId: input.orgId,
      })
      .returning({ id: shiftSignups.id });

    if (!row) throw new Error("Failed to sign up for shift");
    return { id: row.id };
  });
}
