import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, sapAllocations, sapAssignments, sapDayAllocations } from "@playa-os/db/schema";
import { isUniqueViolation } from "@playa-os/portal-infra/db/errors";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq, isNull, sql } from "drizzle-orm";

import { getActiveYear } from "./active-year";

/**
 * SAP (Special Access Pass) domain queries for `/api/v1` (PLA-1202, gap G14).
 *
 * Mirrors the business rules in `apps/portal/src/app/admin/sap/actions.ts`
 * (V3: server derives year from the org's active camp year; legacy allocation
 * rows remain unique within the organization) so the v1 route stays a thin adapter
 * over org-scoped Drizzle (ADR-054, PLA-903).
 */

export async function requireActiveSapYear(orgId: string): Promise<number> {
  const active = await getActiveYear(orgId);
  if (!active) throw new ConflictError("No active camp year — set one in Bookkeeping first");
  return active.year;
}

function requireLegacyYear(year: number | null): number {
  if (year === null) throw new Error("Legacy SAP record is missing its year");
  return year;
}

/**
 * Serialize every write keyed to a SAP access day on a transaction-scoped
 * advisory lock.
 *
 * `SELECT ... FOR UPDATE` locks nothing when the day row does not exist yet, so
 * the two paths that can race on a previously-uncapped date — creating the first
 * assignment (`assertSapDayCapacity`) and adding the day allocation
 * (`upsertSapDayAllocation` / the portal `addDayAllocation`) — need a key both
 * can contend on before either writes. The advisory lock is held until the
 * transaction ends.
 */
async function lockSapDayKey(tx: Tx, orgId: string, year: number, accessDate: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`sap_day:${orgId}:${year}:${accessDate}`}))`);
}

/**
 * Lock the day-allocation row for `(orgId, year, accessDate)`, then refuse the
 * write if the day is already full.
 *
 * `upsertSapDayAllocation` counts assigned SAPs and rewrites `slotsAvailable`
 * in one transaction; a concurrent assignment write that does not take this
 * lock can commit between the count and the update, leaving `slotsAvailable`
 * below the real assigned count (PLA-1233). Holding this row lock across the
 * count + insert makes both sides serialize, and the count here is what makes
 * `slotsAvailable` an actual cap rather than a stale hint.
 *
 * A date with no day-allocation row is uncapped: `SELECT ... FOR UPDATE` on an
 * empty result takes no lock at READ COMMITTED, and there are no slots to
 * undercut.
 *
 * Different organizations can allocate the same date independently, so the
 * row read and advisory lock both include the organization.
 */
async function assertSapDayCapacity(tx: Tx, orgId: string, year: number, accessDate: string): Promise<void> {
  await lockSapDayKey(tx, orgId, year, accessDate);

  const [day] = await tx
    .select({
      id: sapDayAllocations.id,
      slotsAvailable: sapDayAllocations.slotsAvailable,
    })
    .from(sapDayAllocations)
    .where(
      and(
        isNull(sapDayAllocations.eventId),
        eq(sapDayAllocations.orgId, orgId),
        eq(sapDayAllocations.year, year),
        eq(sapDayAllocations.accessDate, accessDate),
      ),
    )
    .for("update")
    .limit(1);
  if (!day) return;
  const [{ assigned }] = await tx
    .select({ assigned: sql<number>`count(*)::int` })
    .from(sapAssignments)
    .where(
      and(
        isNull(sapAssignments.eventId),
        eq(sapAssignments.orgId, orgId),
        eq(sapAssignments.year, year),
        eq(sapAssignments.arrivalDate, accessDate),
      ),
    );
  if ((assigned ?? 0) >= day.slotsAvailable) {
    throw new ConflictError(`No SAP slots remaining for ${accessDate}`);
  }
}

export interface SapAllocationSummary {
  year: number;
  totalAllocated: number;
  notes: string | null;
  totalAssigned: number;
}

/** Current-active-year allocation + derived totals for the org. */
export async function getSapAllocation(orgId: string, selectedYear?: number): Promise<SapAllocationSummary> {
  const year = selectedYear ?? (await requireActiveSapYear(orgId));

  const allocation = await dbAdmin.query.sapAllocations.findFirst({
    where: and(isNull(sapAllocations.eventId), eq(sapAllocations.year, year), eq(sapAllocations.orgId, orgId)),
    columns: { totalAllocated: true, notes: true },
  });

  const [{ assigned }] = await dbAdmin
    .select({ assigned: sql<number>`count(*)::int` })
    .from(sapAssignments)
    .where(and(isNull(sapAssignments.eventId), eq(sapAssignments.orgId, orgId), eq(sapAssignments.year, year)));

  return {
    year,
    totalAllocated: allocation?.totalAllocated ?? 0,
    notes: allocation?.notes ?? null,
    totalAssigned: assigned ?? 0,
  };
}

export interface UpdateSapAllocationInput {
  year?: number;
  totalAllocated: number;
  notes?: string | null;
}

/**
 * Update (or create) the active-year allocation. Fail-closed across org boundary.
 *
 * Returns the updated summary directly (rather than making the caller re-fetch
 * via `getSapAllocation`) so a route handler never re-validates the active year
 * after a successful write — re-validating let a year change between the write
 * and a follow-up read turn a successful update into a misleading 409.
 */
export async function updateSapAllocation(
  orgId: string,
  input: UpdateSapAllocationInput,
): Promise<SapAllocationSummary> {
  const year = input.year ?? (await requireActiveSapYear(orgId));

  const existing = await dbAdmin.query.sapAllocations.findFirst({
    where: and(isNull(sapAllocations.eventId), eq(sapAllocations.orgId, orgId), eq(sapAllocations.year, year)),
    columns: { totalAllocated: true, notes: true },
  });

  try {
    if (existing) {
      await dbAdmin
        .update(sapAllocations)
        .set({ totalAllocated: input.totalAllocated, notes: input.notes || null })
        .where(and(isNull(sapAllocations.eventId), eq(sapAllocations.year, year), eq(sapAllocations.orgId, orgId)));
    } else {
      await dbAdmin.insert(sapAllocations).values({
        year,
        totalAllocated: input.totalAllocated,
        notes: input.notes || null,
        orgId,
      });
    }
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConflictError("Allocation for this year already exists");
    throw err;
  }

  const [{ assigned }] = await dbAdmin
    .select({ assigned: sql<number>`count(*)::int` })
    .from(sapAssignments)
    .where(and(isNull(sapAssignments.eventId), eq(sapAssignments.orgId, orgId), eq(sapAssignments.year, year)));

  return {
    year,
    totalAllocated: input.totalAllocated,
    // Match the `|| null` coercion used in the write above — an empty string is
    // stored as null, so the returned summary must report null too, or a GET
    // right after this PUT would show a different `notes` than this response did.
    notes: input.notes || null,
    totalAssigned: assigned ?? 0,
  };
}

export interface SapDayAllocationRow {
  id: string;
  year: number;
  accessDate: string;
  slotsAvailable: number;
  notes: string | null;
}

/** Day allocations for the org's active year. */
export async function listSapDayAllocations(orgId: string, selectedYear?: number): Promise<SapDayAllocationRow[]> {
  const year = selectedYear ?? (await requireActiveSapYear(orgId));
  const rows = await dbAdmin.query.sapDayAllocations.findMany({
    where: and(isNull(sapDayAllocations.eventId), eq(sapDayAllocations.orgId, orgId), eq(sapDayAllocations.year, year)),
    orderBy: (table, { asc }) => [asc(table.accessDate)],
  });
  return rows.map((row) => ({
    id: row.id,
    year: requireLegacyYear(row.year),
    accessDate: row.accessDate,
    slotsAvailable: row.slotsAvailable,
    notes: row.notes ?? null,
  }));
}

export interface UpsertSapDayAllocationInput {
  year?: number;
  accessDate: string;
  slotsAvailable: number;
  notes?: string | null;
}

/**
 * Add or update the day allocation for `accessDate` in the org's active year.
 *
 * Mirrors `addDayAllocation` / `updateDayAllocation` (actions.ts): legacy
 * rows are scoped to the organization, and an update cannot drop slots below
 * the count already assigned for that day.
 */
export async function upsertSapDayAllocation(
  orgId: string,
  input: UpsertSapDayAllocationInput,
  expectedId?: string,
): Promise<SapDayAllocationRow> {
  const year = input.year ?? (await requireActiveSapYear(orgId));

  return dbAdmin.transaction(async (tx) => {
    // Serialize with assignment creation on a not-yet-created day row, then lock
    // the row through the count + update below so a concurrent assignment insert
    // cannot slip in between them (PLA-1233) — `createSapAssignment` takes the
    // same advisory key and row lock before it inserts.
    await lockSapDayKey(tx, orgId, year, input.accessDate);
    const [existing] = await tx
      .select({ id: sapDayAllocations.id })
      .from(sapDayAllocations)
      .where(
        and(
          isNull(sapDayAllocations.eventId),
          eq(sapDayAllocations.orgId, orgId),
          eq(sapDayAllocations.year, year),
          eq(sapDayAllocations.accessDate, input.accessDate),
        ),
      )
      .for("update")
      .limit(1);

    if (expectedId && existing?.id !== expectedId) throw new NotFoundError("Day allocation", expectedId);
    // An uncapped date can already carry assignments (the assign form allows a
    // free date with no allocation). Adding or lowering the cap below that count
    // would leave `slotsAvailable` under the assigned count, so check on both the
    // insert and the update.
    const [{ assigned }] = await tx
      .select({ assigned: sql<number>`count(*)::int` })
      .from(sapAssignments)
      .where(
        and(
          isNull(sapAssignments.eventId),
          eq(sapAssignments.orgId, orgId),
          eq(sapAssignments.year, year),
          eq(sapAssignments.arrivalDate, input.accessDate),
        ),
      );
    if (input.slotsAvailable < (assigned ?? 0)) {
      throw new ConflictError(`Cannot set slots below ${assigned} already-assigned SAPs for this day`);
    }

    if (existing) {
      await tx
        .update(sapDayAllocations)
        .set({ slotsAvailable: input.slotsAvailable, notes: input.notes || null })
        .where(
          and(
            isNull(sapDayAllocations.eventId),
            eq(sapDayAllocations.id, existing.id),
            eq(sapDayAllocations.orgId, orgId),
          ),
        );

      return {
        id: existing.id,
        year,
        accessDate: input.accessDate,
        slotsAvailable: input.slotsAvailable,
        notes: input.notes || null,
      };
    }

    // Catch a concurrent same-org insert rather than relying on the pre-check.
    let row: { id: string } | undefined;
    try {
      [row] = await tx
        .insert(sapDayAllocations)
        .values({
          year,
          accessDate: input.accessDate,
          slotsAvailable: input.slotsAvailable,
          notes: input.notes || null,
          orgId,
        })
        .returning({ id: sapDayAllocations.id });
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictError("Day allocation for this date already exists");
      throw err;
    }
    if (!row) throw new Error("upsertSapDayAllocation: insert returned no row");

    return {
      id: row.id,
      year,
      accessDate: input.accessDate,
      slotsAvailable: input.slotsAvailable,
      notes: input.notes || null,
    };
  });
}

export interface SapAssignmentRow {
  id: string;
  userId: string;
  year: number;
  sapNumber: string | null;
  vehicleDescription: string | null;
  licensePlate: string | null;
  arrivalDate: string | null;
  notes: string | null;
}

function toAssignmentRow(row: {
  id: string;
  userId: string;
  year: number | null;
  sapNumber: string | null;
  vehicleDescription: string | null;
  licensePlate: string | null;
  arrivalDate: string | null;
  notes: string | null;
}): SapAssignmentRow {
  return {
    id: row.id,
    userId: row.userId,
    year: requireLegacyYear(row.year),
    sapNumber: row.sapNumber ?? null,
    vehicleDescription: row.vehicleDescription ?? null,
    licensePlate: row.licensePlate ?? null,
    arrivalDate: row.arrivalDate ?? null,
    notes: row.notes ?? null,
  };
}

/** SAP assignments for the org's active year. */
export async function listSapAssignments(orgId: string, selectedYear?: number): Promise<SapAssignmentRow[]> {
  const year = selectedYear ?? (await requireActiveSapYear(orgId));
  const rows = await dbAdmin.query.sapAssignments.findMany({
    where: and(isNull(sapAssignments.eventId), eq(sapAssignments.orgId, orgId), eq(sapAssignments.year, year)),
  });
  return rows.map(toAssignmentRow);
}

export interface CreateSapAssignmentInput {
  year?: number;
  userId: string;
  sapNumber?: string | null;
  vehicleDescription?: string | null;
  licensePlate?: string | null;
  arrivalDate?: string | null;
  notes?: string | null;
}

/** Create a SAP assignment for the org's active year. `userId` must be a member of the org. */
export async function createSapAssignment(orgId: string, input: CreateSapAssignmentInput): Promise<SapAssignmentRow> {
  const year = input.year ?? (await requireActiveSapYear(orgId));

  const member = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, input.userId), eq(profiles.orgId, orgId)),
    columns: { id: true },
  });
  if (!member) throw new NotFoundError("Member");

  return dbAdmin.transaction(async (tx) => {
    // Serialize against a concurrent slot reduction for the same access day and
    // refuse an over-capacity insert (PLA-1233): `upsertSapDayAllocation` holds
    // this lock across its count + update, so it either sees this insert or runs
    // entirely before it, and the lock makes this count authoritative.
    if (input.arrivalDate) {
      await assertSapDayCapacity(tx, orgId, year, input.arrivalDate);
    }

    let row: typeof sapAssignments.$inferSelect | undefined;
    try {
      [row] = await tx
        .insert(sapAssignments)
        .values({
          userId: input.userId,
          year,
          sapNumber: input.sapNumber || null,
          vehicleDescription: input.vehicleDescription || null,
          licensePlate: input.licensePlate || null,
          arrivalDate: input.arrivalDate || null,
          notes: input.notes || null,
          orgId,
        })
        .returning();
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError(
          "Member already has a SAP assignment for this year, or the SAP number is already in use",
        );
      }
      throw err;
    }
    if (!row) throw new Error("createSapAssignment: insert returned no row");
    return toAssignmentRow(row);
  });
}

export interface UpdateSapAssignmentInput {
  sapNumber?: string | null;
  vehicleDescription?: string | null;
  licensePlate?: string | null;
  arrivalDate?: string | null;
  notes?: string | null;
}

export async function updateSapAssignment(
  orgId: string,
  assignmentId: string,
  input: UpdateSapAssignmentInput,
): Promise<SapAssignmentRow> {
  if (!assignmentId) throw new ValidationError("assignmentId is required");

  // Every field is optional so a caller can PATCH just one — only set the keys
  // actually present in the input. Building `.set()` unconditionally turned every
  // omitted key into an explicit `null`, silently clearing the other fields.
  const updates: Partial<typeof sapAssignments.$inferInsert> = {};
  if (input.sapNumber !== undefined) updates.sapNumber = input.sapNumber || null;
  if (input.vehicleDescription !== undefined) updates.vehicleDescription = input.vehicleDescription || null;
  if (input.licensePlate !== undefined) updates.licensePlate = input.licensePlate || null;
  if (input.arrivalDate !== undefined) updates.arrivalDate = input.arrivalDate || null;
  if (input.notes !== undefined) updates.notes = input.notes || null;
  if (Object.keys(updates).length === 0) throw new ValidationError("At least one field must be provided");

  return dbAdmin.transaction(async (tx) => {
    // Read + lock the assignment to learn its year and current arrival date, so
    // moving it onto a different day can capacity-check that day under the same
    // lock the day-allocation writes take (PLA-1233).
    const [current] = await tx
      .select({ id: sapAssignments.id, year: sapAssignments.year, arrivalDate: sapAssignments.arrivalDate })
      .from(sapAssignments)
      .where(and(isNull(sapAssignments.eventId), eq(sapAssignments.id, assignmentId), eq(sapAssignments.orgId, orgId)))
      .for("update")
      .limit(1);
    if (!current) throw new NotFoundError("Assignment", assignmentId);

    const nextArrival = updates.arrivalDate;
    if (nextArrival && nextArrival !== current.arrivalDate) {
      await assertSapDayCapacity(tx, orgId, requireLegacyYear(current.year), nextArrival);
    }

    let row: typeof sapAssignments.$inferSelect | undefined;
    try {
      [row] = await tx
        .update(sapAssignments)
        .set(updates)
        .where(
          and(isNull(sapAssignments.eventId), eq(sapAssignments.id, assignmentId), eq(sapAssignments.orgId, orgId)),
        )
        .returning();
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictError("SAP number is already in use");
      throw err;
    }

    if (!row) throw new NotFoundError("Assignment", assignmentId);
    return toAssignmentRow(row);
  });
}

export async function deleteSapAssignment(orgId: string, assignmentId: string): Promise<void> {
  const deleted = await dbAdmin
    .delete(sapAssignments)
    .where(and(isNull(sapAssignments.eventId), eq(sapAssignments.id, assignmentId), eq(sapAssignments.orgId, orgId)))
    .returning({ id: sapAssignments.id });

  if (deleted.length === 0) throw new NotFoundError("Assignment", assignmentId);
}

/** Resolve a day by its tenant-scoped id; the stored year wins over active-year state. */
export async function updateSapDayAllocation(
  orgId: string,
  id: string,
  input: { slotsAvailable: number; notes?: string | null },
): Promise<SapDayAllocationRow> {
  const row = await dbAdmin.query.sapDayAllocations.findFirst({
    where: and(isNull(sapDayAllocations.eventId), eq(sapDayAllocations.id, id), eq(sapDayAllocations.orgId, orgId)),
    columns: { year: true, accessDate: true },
  });
  if (!row) throw new NotFoundError("Day allocation", id);
  return upsertSapDayAllocation(orgId, { ...input, year: requireLegacyYear(row.year), accessDate: row.accessDate }, id);
}

export async function deleteSapDayAllocation(orgId: string, id: string): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    const row = await tx.query.sapDayAllocations.findFirst({
      where: and(isNull(sapDayAllocations.eventId), eq(sapDayAllocations.id, id), eq(sapDayAllocations.orgId, orgId)),
      columns: { year: true, accessDate: true },
    });
    if (!row) throw new NotFoundError("Day allocation", id);
    await lockSapDayKey(tx, orgId, requireLegacyYear(row.year), row.accessDate);
    const deleted = await tx
      .delete(sapDayAllocations)
      .where(and(isNull(sapDayAllocations.eventId), eq(sapDayAllocations.id, id), eq(sapDayAllocations.orgId, orgId)))
      .returning({ id: sapDayAllocations.id });
    if (!deleted.length) throw new NotFoundError("Day allocation", id);
  });
}

export async function getSapRoster(orgId: string, selectedYear?: number) {
  const year = selectedYear ?? (await requireActiveSapYear(orgId));
  return dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      role: profiles.role,
      status: profiles.status,
      buildArrivalDate: memberCampYears.buildArrivalDate,
    })
    .from(profiles)
    .leftJoin(
      memberCampYears,
      and(eq(memberCampYears.userId, profiles.id), eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year)),
    )
    .where(eq(profiles.orgId, orgId));
}
