import { and, eq, gte, inArray, lte, type SQL, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { profiles, shiftSignups, shifts, shiftTypes } from "../schema/schema";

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
  // Open = unlimited capacity, or fewer OCCUPYING signups than maxSlots. Counted in SQL
  // (not post-query) so limit/offset pagination applies to the open set.
  //
  // Mirrors signUpMemberForShift's capacity check (packages/portal-data/src/shifts/
  // signup-guards.ts), so a shift can never be listed as open and then reject signup as
  // full — or the reverse, which is what happened before: this previously counted EVERY
  // row, on the stated premise that "shift_signups has no 'cancelled' status". That was
  // wrong. Cancellation and waitlisting are timestamp COLUMNS (canceled_at, waitlisted_at),
  // not status values, and neither occupies a slot — so a shift with any cancellation was
  // reported full while it still had room, including through the public /api/v1 openOnly
  // filter (PLA-983).
  if (filters.openOnly) {
    conditions.push(
      sql`(${shifts.maxSlots} IS NULL OR ${shifts.maxSlots} > (SELECT count(*) FROM ${shiftSignups} WHERE ${shiftSignups.shiftId} = ${shifts.id} AND ${shiftSignups.orgId} = ${orgId} AND ${shiftSignups.canceledAt} IS NULL AND ${shiftSignups.waitlistedAt} IS NULL))`,
    );
  }

  return dbAdmin.query.shifts.findMany({
    where: and(...conditions),
    with: {
      shiftType: { columns: { id: true, name: true, description: true } },
      shiftSignups: {
        columns: { id: true, userId: true, status: true, role: true, canceledAt: true, waitlistedAt: true },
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

/** Admin planner projection. Every joined tenant-owned row is constrained to orgId. */
export async function listAdminShifts(orgId: string, filters: Pick<ShiftFilters, "year" | "limit" | "offset"> = {}) {
  const shiftsPage = await dbAdmin
    .select({
      id: shifts.id,
      orgId: shifts.orgId,
      shiftDate: shifts.shiftDate,
      year: shifts.year,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      maxSlots: shifts.maxSlots,
      notes: shifts.notes,
      isPublished: shifts.isPublished,
      shiftTypeId: shiftTypes.id,
      shiftTypeName: shiftTypes.name,
      shiftTypeDescription: shiftTypes.description,
      shiftTypeDurationHours: shiftTypes.durationHours,
    })
    .from(shifts)
    .leftJoin(shiftTypes, and(eq(shiftTypes.id, shifts.shiftTypeId), eq(shiftTypes.orgId, orgId)))
    .where(and(eq(shifts.orgId, orgId), filters.year === undefined ? undefined : eq(shifts.year, filters.year)))
    .orderBy(shifts.shiftDate, shifts.id)
    .limit(filters.limit ?? 50)
    .offset(filters.offset ?? 0);

  if (shiftsPage.length === 0) return [];
  const signupRows = await dbAdmin
    .select({
      id: shiftSignups.id,
      userId: shiftSignups.userId,
      status: shiftSignups.status,
      role: shiftSignups.role,
      forceAssigned: shiftSignups.forceAssigned,
      canceledAt: shiftSignups.canceledAt,
      waitlistedAt: shiftSignups.waitlistedAt,
      memberId: profiles.id,
      memberName: profiles.name,
      dietaryRestrictions: profiles.dietaryRestrictions,
      shiftId: shiftSignups.shiftId,
    })
    .from(shiftSignups)
    .leftJoin(profiles, and(eq(profiles.id, shiftSignups.userId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(shiftSignups.orgId, orgId),
        inArray(
          shiftSignups.shiftId,
          shiftsPage.map((shift) => shift.id),
        ),
      ),
    )
    .orderBy(shiftSignups.id);
  const signupsByShift = new Map<string, typeof signupRows>();
  for (const signup of signupRows) {
    const signups = signupsByShift.get(signup.shiftId) ?? [];
    signups.push(signup);
    signupsByShift.set(signup.shiftId, signups);
  }
  return shiftsPage.map(({ shiftTypeId, shiftTypeName, shiftTypeDescription, shiftTypeDurationHours, ...shift }) => ({
    ...shift,
    shiftType: shiftTypeId
      ? {
          id: shiftTypeId,
          name: shiftTypeName ?? "",
          description: shiftTypeDescription,
          durationHours: shiftTypeDurationHours,
        }
      : null,
    shiftSignups: (signupsByShift.get(shift.id) ?? []).map(
      ({ shiftId: _shiftId, memberId, memberName, dietaryRestrictions, ...signup }) => ({
        ...signup,
        member: memberId ? { id: memberId, name: memberName, dietaryRestrictions } : null,
      }),
    ),
  }));
}

/** List org-owned shift types for the admin planner. */
export async function listAdminShiftTypes(orgId: string) {
  return dbAdmin
    .select({
      id: shiftTypes.id,
      name: shiftTypes.name,
      description: shiftTypes.description,
      durationHours: shiftTypes.durationHours,
    })
    .from(shiftTypes)
    .where(eq(shiftTypes.orgId, orgId))
    .orderBy(shiftTypes.name);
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
    isPublished: input.isPublished ?? true,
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
 * Admin-assign a member to a shift, atomically. Like `signUpMemberForShift`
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
