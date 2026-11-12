import { and, eq, gte, inArray, isNull, lte, type SQL, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import type { Tx } from "../plan-limits";
import { profiles, shiftSignups, shifts, shiftTypes } from "../schema/schema";
import { annualRows } from "./annual-rows";
import { resolveSelfSignupCapacity } from "./shift-policy";
import {
  countActiveShiftSignups,
  lockShiftForSignup,
  lockShiftRows,
  participatesInShiftEvent,
  promoteShiftWaitlist,
  ShiftCapacityBelowSignupsError,
  ShiftParticipationRequiredError,
} from "./shift-queue";

type ShiftFilters = {
  /** Filter by shift date range (inclusive). ISO date strings (YYYY-MM-DD). */
  fromDate?: string;
  toDate?: string;
  /**
   * Filter to a canonical organization event. Takes precedence over the legacy year filter.
   * `null` selects untagged rows only (`event_id IS NULL`): the ADR-132 annual path, paired with `year`.
   */
  eventId?: string | null;
  /** A camp year's annual rows (`event_id IS NULL`); an event is read by `eventId`. */
  year?: number;
  /**
   * Only the year-scoped rows (`event_id IS NULL`), the ADR-132 annual path. Ignored when
   * `eventId` is set. A `year` already reads annual rows only; this matters without a year.
   */
  annualOnly?: boolean;
  /** Filter by shift type. */
  shiftTypeId?: string;
  /** Only return shifts that have been published to members. */
  publishedOnly?: boolean;
  /** Only return shifts with available slots under the caller's null-capacity policy. */
  openOnly?: boolean;
  /** Optional effective capacity for a stored null maxSlots; omitted preserves legacy unlimited capacity. */
  nullCapacityDefault?: number;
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
 * Event/year condition shared by the list queries. A string `eventId` selects that event and
 * ignores `year`; a `year` selects that year's annual rows (`annualRows`: `event_id IS NULL`), never
 * an event's rows that carry the year (playa-0i3qp.11.100); `null` (or `annualOnly`) with no year
 * selects every untagged row; nothing at all adds no condition.
 */
function shiftScopeCondition(filters: Pick<ShiftFilters, "eventId" | "year" | "annualOnly">): SQL | undefined {
  if (typeof filters.eventId === "string") return eq(shifts.eventId, filters.eventId);
  if (filters.year !== undefined) return annualRows(shifts, filters.year);
  return filters.eventId === null || filters.annualOnly ? isNull(shifts.eventId) : undefined;
}

/**
 * List shifts with optional filters. Each shift includes its type and
 * an array of signups (id, userId, status, role) so callers can compute
 * counts or display assignees without a second query.
 */
export async function listShifts(orgId: string, filters: ShiftFilters = {}) {
  const conditions: SQL[] = [eq(shifts.orgId, orgId)];

  if (filters.fromDate !== undefined) conditions.push(gte(shifts.shiftDate, filters.fromDate));
  if (filters.toDate !== undefined) conditions.push(lte(shifts.shiftDate, filters.toDate));
  const scope = shiftScopeCondition(filters);
  if (scope) conditions.push(scope);
  if (filters.shiftTypeId !== undefined) conditions.push(eq(shifts.shiftTypeId, filters.shiftTypeId));
  if (filters.publishedOnly) conditions.push(eq(shifts.isPublished, true));
  // Count only occupying rows in SQL so pagination applies to the open set.
  // Private/admin callers retain null-as-unlimited unless they supply a policy default.
  if (filters.openOnly) {
    const occupied = sql`(SELECT count(*) FROM ${shiftSignups} WHERE ${shiftSignups.shiftId} = ${shifts.id} AND ${shiftSignups.orgId} = ${orgId} AND ${shiftSignups.canceledAt} IS NULL AND ${shiftSignups.waitlistedAt} IS NULL)`;
    conditions.push(
      filters.nullCapacityDefault === undefined
        ? sql`(${shifts.maxSlots} IS NULL OR ${shifts.maxSlots} > ${occupied})`
        : sql`COALESCE(${shifts.maxSlots}, ${filters.nullCapacityDefault}) > ${occupied}`,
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
export async function listAdminShifts(
  orgId: string,
  filters: Pick<ShiftFilters, "eventId" | "year" | "limit" | "offset"> = {},
) {
  const shiftsPage = await dbAdmin
    .select({
      id: shifts.id,
      orgId: shifts.orgId,
      shiftDate: shifts.shiftDate,
      year: shifts.year,
      eventId: shifts.eventId,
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
    .where(and(eq(shifts.orgId, orgId), shiftScopeCondition(filters)))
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
export async function getShiftById(id: string, orgId: string, tx?: Tx) {
  return (tx ?? dbAdmin).query.shifts.findFirst({
    where: and(eq(shifts.id, id), eq(shifts.orgId, orgId)),
    with: {
      shiftType: { columns: { id: true, name: true, description: true } },
      shiftSignups: {
        columns: {
          id: true,
          userId: true,
          status: true,
          role: true,
          forceAssigned: true,
          canceledAt: true,
          waitlistedAt: true,
        },
      },
    },
  });
}

/** Columns an admin may set when creating a shift. */
export type CreateShiftInput = {
  shiftTypeId: string;
  shiftDate: string;
  year: number;
  /** Canonical event the shift belongs to (ADR-132). Omitted or null leaves the shift untagged. */
  eventId?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  maxSlots?: number | null;
  notes?: string | null;
  isPublished?: boolean;
};

/**
 * Columns an admin may change when updating a shift. `event_id` is never writable here:
 * the composite `shift_signups(org_id, event_id, shift_id)` FK would reject the move once
 * the shift has signups.
 */
export type UpdateShiftInput = Partial<Omit<CreateShiftInput, "year" | "eventId">> & { year?: number };

/** Optional guards checked against the locked shift row before an update. */
export type UpdateShiftOptions = {
  /** Only update when the locked row belongs to this event; a mismatch reads as not found. */
  expectedEventId?: string;
};

/**
 * Create a shift for an org. Returns the inserted row (with type + empty
 * signup list, shaped like `getShiftById`) or undefined on failure.
 */
export async function createShift(orgId: string, input: CreateShiftInput, transaction?: Tx) {
  const values: typeof shifts.$inferInsert = {
    orgId,
    shiftTypeId: input.shiftTypeId,
    shiftDate: input.shiftDate,
    year: input.year,
    eventId: input.eventId ?? null,
    startTime: input.startTime ?? null,
    endTime: input.endTime ?? null,
    notes: input.notes ?? null,
    isPublished: input.isPublished ?? true,
  };
  // Preserve an explicit `null` (unlimited capacity); omit only when undefined
  // so the DB default applies. `?? undefined` would silently swallow null.
  if (input.maxSlots !== undefined) values.maxSlots = input.maxSlots;

  const [row] = await (transaction ?? dbAdmin).insert(shifts).values(values).returning({ id: shifts.id });

  if (!row) return undefined;
  return getShiftById(row.id, orgId, transaction);
}

/**
 * Update a shift's mutable columns, scoped to org. Returns the refreshed
 * shift, or undefined if no shift with that id exists in the org, or when
 * `options.expectedEventId` does not match the locked row's event.
 */
export async function updateShift(
  id: string,
  orgId: string,
  input: UpdateShiftInput,
  transaction?: Tx,
  options: UpdateShiftOptions = {},
) {
  const values: Partial<typeof shifts.$inferInsert> = { updatedAt: new Date().toISOString() };
  if (input.shiftTypeId !== undefined) values.shiftTypeId = input.shiftTypeId;
  if (input.shiftDate !== undefined) values.shiftDate = input.shiftDate;
  if (input.year !== undefined) values.year = input.year;
  if (input.startTime !== undefined) values.startTime = input.startTime;
  if (input.endTime !== undefined) values.endTime = input.endTime;
  if (input.maxSlots !== undefined) values.maxSlots = input.maxSlots;
  if (input.notes !== undefined) values.notes = input.notes;
  if (input.isPublished !== undefined) values.isPublished = input.isPublished;

  const apply = async (tx: Tx) => {
    const [locked] = await lockShiftRows(tx, orgId, [id]);
    if (!locked) return undefined;
    if (options.expectedEventId !== undefined && locked.event_id !== options.expectedEventId) return undefined;
    // Capacity may not drop below the members already seated (playa-0i3qp.5). Checked under the
    // shift lock, which every signup path also takes, so the count cannot grow before the update.
    // Only a decrease is checked: an admin-over-assigned shift stays editable at its capacity.
    // Capacities are compared as promotion sees them, so null is the self-service default.
    if (input.maxSlots !== undefined) {
      const nextCapacity = resolveSelfSignupCapacity(input.maxSlots);
      if (nextCapacity < resolveSelfSignupCapacity(locked.max_slots)) {
        const active = await countActiveShiftSignups(tx, orgId, id);
        if (active > nextCapacity) throw new ShiftCapacityBelowSignupsError(active, nextCapacity);
      }
    }
    const [row] = await tx
      .update(shifts)
      .set(values)
      .where(and(eq(shifts.id, id), eq(shifts.orgId, orgId)))
      .returning({ id: shifts.id });
    if (!row) return undefined;
    await promoteShiftWaitlist(tx, orgId, row.id);
    return row.id;
  };
  if (transaction) {
    const changed = await apply(transaction);
    return changed ? getShiftById(changed, orgId, transaction) : undefined;
  }
  const changed = await dbAdmin.transaction(apply);
  return changed ? getShiftById(changed, orgId) : undefined;
}

/** Remove an org-owned signup after locking its parent, then reconcile any queued vacancies. */
export async function removeShiftSignupAsAdmin(id: string, orgId: string, transaction?: Tx): Promise<boolean> {
  const apply = async (tx: Tx) => {
    const signup = await tx.query.shiftSignups.findFirst({
      where: and(eq(shiftSignups.id, id), eq(shiftSignups.orgId, orgId)),
      columns: { id: true, shiftId: true },
    });
    if (!signup || !(await lockShiftRows(tx, orgId, [signup.shiftId])).length) return false;
    const deleted = await tx
      .delete(shiftSignups)
      .where(and(eq(shiftSignups.id, id), eq(shiftSignups.orgId, orgId), eq(shiftSignups.shiftId, signup.shiftId)))
      .returning({ id: shiftSignups.id });
    if (!deleted.length) return false;
    await promoteShiftWaitlist(tx, orgId, signup.shiftId);
    return true;
  };
  return transaction ? apply(transaction) : dbAdmin.transaction(apply);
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
 * the shift doesn't exist in this org. On an event-tagged shift the member's
 * participation row is locked first (global order, playa-0i3qp.5) and a
 * non-participant is refused with `ShiftParticipationRequiredError`.
 */
export async function assignMemberToShift(input: {
  orgId: string;
  shiftId: string;
  userId: string;
  assignedByUserId?: string;
  role?: ShiftSignupRole;
}): Promise<{ id: string }> {
  return dbAdmin.transaction(async (tx) => {
    const locked = await lockShiftForSignup(tx, input.orgId, input.shiftId, [input.userId], {
      actorProfileIds: input.assignedByUserId ? [input.assignedByUserId] : [],
    });
    if (!locked) throw new Error("Shift not found");
    if (locked.shift.event_id && !participatesInShiftEvent(locked.participations.get(input.userId)))
      throw new ShiftParticipationRequiredError();
    const shift = { id: locked.shift.id, maxSlots: locked.shift.max_slots };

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
