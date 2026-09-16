import { dbAdmin } from "@playa-os/db/client";
import { profiles, sapAllocations, sapAssignments, sapDayAllocations } from "@playa-os/db/schema";
import { isUniqueViolation } from "@playa-os/portal-infra/db/errors";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq, sql } from "drizzle-orm";

import { getActiveYear } from "./active-year";

/**
 * SAP (Special Access Pass) domain queries for `/api/v1` (PLA-1202, gap G14).
 *
 * Mirrors the business rules in `apps/portal/src/app/admin/sap/actions.ts`
 * (V3: server derives year from the org's active camp year; the day-allocation
 * table has a global UNIQUE(year, access_date) with no org_id, so writes must
 * fail-closed across the org boundary) so the v1 route stays a thin adapter
 * over org-scoped Drizzle (ADR-054, PLA-903).
 */

export async function requireActiveSapYear(orgId: string): Promise<number> {
  const active = await getActiveYear(orgId);
  if (!active) throw new ConflictError("No active camp year — set one in Bookkeeping first");
  return active.year;
}

export interface SapAllocationSummary {
  year: number;
  totalAllocated: number;
  notes: string | null;
  totalAssigned: number;
}

/** Current-active-year allocation + derived totals for the org. */
export async function getSapAllocation(orgId: string): Promise<SapAllocationSummary> {
  const year = await requireActiveSapYear(orgId);

  const allocation = await dbAdmin.query.sapAllocations.findFirst({
    where: and(eq(sapAllocations.year, year), eq(sapAllocations.orgId, orgId)),
    columns: { totalAllocated: true, notes: true },
  });

  const [{ assigned }] = await dbAdmin
    .select({ assigned: sql<number>`count(*)::int` })
    .from(sapAssignments)
    .where(and(eq(sapAssignments.orgId, orgId), eq(sapAssignments.year, year)));

  return {
    year,
    totalAllocated: allocation?.totalAllocated ?? 0,
    notes: allocation?.notes ?? null,
    totalAssigned: assigned ?? 0,
  };
}

export interface UpdateSapAllocationInput {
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
  const year = await requireActiveSapYear(orgId);

  // sap_allocations.year is the only unique column (no composite (org_id, year)) —
  // pre-check by year and abort if a row exists for a different org (see actions.ts).
  // The check is still TOCTOU against a concurrent insert for the same year by
  // another org, so the insert below also catches the unique violation directly.
  const existing = await dbAdmin.query.sapAllocations.findFirst({
    where: eq(sapAllocations.year, year),
    columns: { orgId: true },
  });
  if (existing && existing.orgId !== orgId) {
    throw new ConflictError("Allocation for this year is held by another org");
  }

  try {
    if (existing) {
      await dbAdmin
        .update(sapAllocations)
        .set({ totalAllocated: input.totalAllocated, notes: input.notes || null })
        .where(and(eq(sapAllocations.year, year), eq(sapAllocations.orgId, orgId)));
    } else {
      await dbAdmin.insert(sapAllocations).values({
        year,
        totalAllocated: input.totalAllocated,
        notes: input.notes || null,
        orgId,
      });
    }
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConflictError("Allocation for this year is held by another org");
    throw err;
  }

  const [{ assigned }] = await dbAdmin
    .select({ assigned: sql<number>`count(*)::int` })
    .from(sapAssignments)
    .where(and(eq(sapAssignments.orgId, orgId), eq(sapAssignments.year, year)));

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
export async function listSapDayAllocations(orgId: string): Promise<SapDayAllocationRow[]> {
  const year = await requireActiveSapYear(orgId);
  const rows = await dbAdmin.query.sapDayAllocations.findMany({
    where: and(eq(sapDayAllocations.orgId, orgId), eq(sapDayAllocations.year, year)),
    orderBy: (table, { asc }) => [asc(table.accessDate)],
  });
  return rows.map((row) => ({
    id: row.id,
    year: row.year,
    accessDate: row.accessDate,
    slotsAvailable: row.slotsAvailable,
    notes: row.notes ?? null,
  }));
}

export interface UpsertSapDayAllocationInput {
  accessDate: string;
  slotsAvailable: number;
  notes?: string | null;
}

/**
 * Add or update the day allocation for `accessDate` in the org's active year.
 *
 * Mirrors `addDayAllocation` / `updateDayAllocation` (actions.ts): a new date
 * fails closed if another org already holds a row for (year, accessDate) — the
 * global UNIQUE constraint has no org_id — and an update cannot drop slots
 * below the count already assigned for that day.
 */
export async function upsertSapDayAllocation(
  orgId: string,
  input: UpsertSapDayAllocationInput,
): Promise<SapDayAllocationRow> {
  const year = await requireActiveSapYear(orgId);

  return dbAdmin.transaction(async (tx) => {
    const existing = await tx.query.sapDayAllocations.findFirst({
      where: and(eq(sapDayAllocations.year, year), eq(sapDayAllocations.accessDate, input.accessDate)),
      columns: { id: true, orgId: true },
    });

    if (existing && existing.orgId !== orgId) {
      throw new ConflictError("Day allocation for this date is held by another org");
    }

    if (existing) {
      const [{ assigned }] = await tx
        .select({ assigned: sql<number>`count(*)::int` })
        .from(sapAssignments)
        .where(
          and(
            eq(sapAssignments.orgId, orgId),
            eq(sapAssignments.year, year),
            eq(sapAssignments.arrivalDate, input.accessDate),
          ),
        );
      if (input.slotsAvailable < (assigned ?? 0)) {
        throw new ConflictError(`Cannot reduce slots below ${assigned} already-assigned SAPs for this day`);
      }

      await tx
        .update(sapDayAllocations)
        .set({ slotsAvailable: input.slotsAvailable, notes: input.notes || null })
        .where(and(eq(sapDayAllocations.id, existing.id), eq(sapDayAllocations.orgId, orgId)));

      return {
        id: existing.id,
        year,
        accessDate: input.accessDate,
        slotsAvailable: input.slotsAvailable,
        notes: input.notes || null,
      };
    }

    // `existing` above is a read outside any row lock, so it is TOCTOU against a
    // concurrent insert for the same (year, accessDate) by another org — catch the
    // unique violation directly rather than relying on the pre-check alone.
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
      if (isUniqueViolation(err)) throw new ConflictError("Day allocation for this date is held by another org");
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
  year: number;
  sapNumber: string | null;
  vehicleDescription: string | null;
  licensePlate: string | null;
  arrivalDate: string | null;
  notes: string | null;
}): SapAssignmentRow {
  return {
    id: row.id,
    userId: row.userId,
    year: row.year,
    sapNumber: row.sapNumber ?? null,
    vehicleDescription: row.vehicleDescription ?? null,
    licensePlate: row.licensePlate ?? null,
    arrivalDate: row.arrivalDate ?? null,
    notes: row.notes ?? null,
  };
}

/** SAP assignments for the org's active year. */
export async function listSapAssignments(orgId: string): Promise<SapAssignmentRow[]> {
  const year = await requireActiveSapYear(orgId);
  const rows = await dbAdmin.query.sapAssignments.findMany({
    where: and(eq(sapAssignments.orgId, orgId), eq(sapAssignments.year, year)),
  });
  return rows.map(toAssignmentRow);
}

export interface CreateSapAssignmentInput {
  userId: string;
  sapNumber?: string | null;
  vehicleDescription?: string | null;
  licensePlate?: string | null;
  arrivalDate?: string | null;
  notes?: string | null;
}

/** Create a SAP assignment for the org's active year. `userId` must be a member of the org. */
export async function createSapAssignment(orgId: string, input: CreateSapAssignmentInput): Promise<SapAssignmentRow> {
  const year = await requireActiveSapYear(orgId);

  const member = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, input.userId), eq(profiles.orgId, orgId)),
    columns: { id: true },
  });
  if (!member) throw new NotFoundError("Member");

  let row: SapAssignmentRow | undefined;
  try {
    [row] = await dbAdmin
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
      throw new ConflictError("Member already has a SAP assignment for this year, or the SAP number is already in use");
    }
    throw err;
  }
  if (!row) throw new Error("createSapAssignment: insert returned no row");
  return toAssignmentRow(row);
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

  let row: SapAssignmentRow | undefined;
  try {
    [row] = await dbAdmin
      .update(sapAssignments)
      .set(updates)
      .where(and(eq(sapAssignments.id, assignmentId), eq(sapAssignments.orgId, orgId)))
      .returning();
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConflictError("SAP number is already in use");
    throw err;
  }

  if (!row) throw new NotFoundError("Assignment", assignmentId);
  return toAssignmentRow(row);
}

export async function deleteSapAssignment(orgId: string, assignmentId: string): Promise<void> {
  const deleted = await dbAdmin
    .delete(sapAssignments)
    .where(and(eq(sapAssignments.id, assignmentId), eq(sapAssignments.orgId, orgId)))
    .returning({ id: sapAssignments.id });

  if (deleted.length === 0) throw new NotFoundError("Assignment", assignmentId);
}
