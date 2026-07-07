import { and, eq, gte, lte, type SQL, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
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
  /** Only return shifts with available slots (unlimited, or non-cancelled signups < maxSlots). */
  openOnly?: boolean;
  /** Max rows to return (pagination, default 50, max 100). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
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
  // Open = unlimited capacity, or fewer signups than maxSlots. Counted in SQL (not
  // post-query) so limit/offset pagination applies to the open set. Mirrors signupForShift's
  // capacity check exactly — total org-scoped signup rows >= maxSlots means full — so a shift
  // can never be returned as open and then reject signup with "Shift is full".
  // Note: shift_signups has no 'cancelled' status (CHECK: signed_up|confirmed|completed|no_show)
  // and signupForShift counts every row, so this counts every row too.
  if (filters.openOnly) {
    conditions.push(
      sql`(${shifts.maxSlots} IS NULL OR ${shifts.maxSlots} > (SELECT count(*) FROM ${shiftSignups} WHERE ${shiftSignups.shiftId} = ${shifts.id} AND ${shiftSignups.orgId} = ${orgId}))`,
    );
  }

  return dbAdmin.query.shifts.findMany({
    where: and(...conditions),
    with: {
      shiftType: { columns: { id: true, name: true, description: true } },
      shiftSignups: {
        columns: { id: true, userId: true, status: true, role: true },
      },
    },
    // Secondary sort on id keeps offset pagination deterministic when dates tie.
    orderBy: [shifts.shiftDate, shifts.id],
    // No default limit — omitting it returns all rows, matching listProfiles/listApplications
    // (the v1 route always passes an explicit limit; other callers like MCP get the full set).
    limit: filters.limit,
    offset: filters.offset,
  });
}

/**
 * Get a single shift by ID, including signups.
 */
export async function getShiftById(id: string, orgId: string) {
  return dbAdmin.query.shifts.findFirst({
    where: and(eq(shifts.id, id), eq(shifts.orgId, orgId)),
    with: {
      shiftType: { columns: { id: true, name: true, description: true } },
      shiftSignups: {
        columns: { id: true, userId: true, status: true, role: true, forceAssigned: true },
      },
    },
  });
}

/** Columns an admin may set when creating a shift. */
export type CreateShiftInput = {
  shiftTypeId: string;
  shiftDate: string;
  year: number;
  startTime?: string | null;
  endTime?: string | null;
  maxSlots?: number | null;
  notes?: string | null;
  isPublished?: boolean;
};

/** Columns an admin may change when updating a shift. */
export type UpdateShiftInput = Partial<Omit<CreateShiftInput, "year">> & { year?: number };

/**
 * Create a shift for an org. Returns the inserted row (with type + empty
 * signup list, shaped like `getShiftById`) or undefined on failure.
 */
export async function createShift(orgId: string, input: CreateShiftInput) {
  const values: typeof shifts.$inferInsert = {
    orgId,
    shiftTypeId: input.shiftTypeId,
    shiftDate: input.shiftDate,
    year: input.year,
    startTime: input.startTime ?? null,
    endTime: input.endTime ?? null,
    notes: input.notes ?? null,
    isPublished: input.isPublished ?? false,
  };
  // Preserve an explicit `null` (unlimited capacity); omit only when undefined
  // so the DB default applies. `?? undefined` would silently swallow null.
  if (input.maxSlots !== undefined) values.maxSlots = input.maxSlots;

  const [row] = await dbAdmin.insert(shifts).values(values).returning({ id: shifts.id });

  if (!row) return undefined;
  return getShiftById(row.id, orgId);
}

/**
 * Update a shift's mutable columns, scoped to org. Returns the refreshed
 * shift, or undefined if no shift with that id exists in the org.
 */
export async function updateShift(id: string, orgId: string, input: UpdateShiftInput) {
  const values: Partial<typeof shifts.$inferInsert> = { updatedAt: new Date().toISOString() };
  if (input.shiftTypeId !== undefined) values.shiftTypeId = input.shiftTypeId;
  if (input.shiftDate !== undefined) values.shiftDate = input.shiftDate;
  if (input.year !== undefined) values.year = input.year;
  if (input.startTime !== undefined) values.startTime = input.startTime;
  if (input.endTime !== undefined) values.endTime = input.endTime;
  if (input.maxSlots !== undefined) values.maxSlots = input.maxSlots;
  if (input.notes !== undefined) values.notes = input.notes;
  if (input.isPublished !== undefined) values.isPublished = input.isPublished;

  const [row] = await dbAdmin
    .update(shifts)
    .set(values)
    .where(and(eq(shifts.id, id), eq(shifts.orgId, orgId)))
    .returning({ id: shifts.id });

  if (!row) return undefined;
  return getShiftById(row.id, orgId);
}

/**
 * Set a shift's `isPublished` flag, scoped to org. Returns the refreshed
 * shift, or undefined if the shift doesn't exist in the org.
 */
export async function setShiftPublished(id: string, orgId: string, isPublished: boolean) {
  const [row] = await dbAdmin
    .update(shifts)
    .set({ isPublished, updatedAt: new Date().toISOString() })
    .where(and(eq(shifts.id, id), eq(shifts.orgId, orgId)))
    .returning({ id: shifts.id });

  if (!row) return undefined;
  return getShiftById(row.id, orgId);
}

/**
 * Delete a shift, scoped to org. Cascades to its signups via the
 * `shift_signups_shift_id_fkey` ON DELETE CASCADE constraint. Returns true
 * if a row was deleted, false if no matching shift existed in the org.
 */
export async function deleteShift(id: string, orgId: string): Promise<boolean> {
  const deleted = await dbAdmin
    .delete(shifts)
    .where(and(eq(shifts.id, id), eq(shifts.orgId, orgId)))
    .returning({ id: shifts.id });
  return deleted.length > 0;
}

/**
 * Admin-assign a member to a shift, atomically. Like {@link signupForShift}
 * but the row is flagged `forceAssigned = true` so it is distinguishable from
 * a self-signup. Capacity + duplicate checks run inside a `FOR UPDATE`
 * transaction. Throws if the shift is full, the member is already on it, or
 * the shift doesn't exist in this org.
 */
export async function assignMemberToShift(input: {
  orgId: string;
  shiftId: string;
  userId: string;
  assignedByUserId?: string;
  role?: ShiftSignupRole;
}): Promise<{ id: string }> {
  return dbAdmin.transaction(async (tx) => {
    const [shift] = await tx
      .select({ id: shifts.id, maxSlots: shifts.maxSlots })
      .from(shifts)
      .where(and(eq(shifts.id, input.shiftId), eq(shifts.orgId, input.orgId)))
      .for("update");

    if (!shift) throw new Error("Shift not found");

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
        signedUpByUserId: input.assignedByUserId,
        role: input.role ?? "volunteer",
        status: "confirmed",
        forceAssigned: true,
        orgId: input.orgId,
      })
      .returning({ id: shiftSignups.id });

    if (!row) throw new Error("Failed to assign member to shift");
    return { id: row.id };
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
  return dbAdmin.transaction(async (tx) => {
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
