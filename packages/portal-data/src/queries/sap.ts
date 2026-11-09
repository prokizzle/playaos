import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  campParticipationDetails,
  eventParticipations,
  memberCampYears,
  profiles,
  sapAllocations,
  sapAssignments,
  sapDayAllocations,
} from "@playa-os/db/schema";
import { isUniqueViolation } from "@playa-os/portal-infra/db/errors";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq, isNull, type SQL, sql } from "drizzle-orm";

import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import { lockShelterProfiles } from "../shelters/profile-lock";
import { getActiveYear } from "./active-year";

/**
 * SAP (Special Access Pass) domain queries for `/api/v1` (PLA-1202, gap G14).
 *
 * Mirrors the business rules in `apps/portal/src/app/admin/sap/actions.ts`
 * (V3: server derives year from the org's active camp year; legacy allocation
 * rows remain unique within the organization) so the v1 route stays a thin adapter
 * over org-scoped Drizzle (ADR-054, PLA-903).
 *
 * Event scope (ADR-132): every list and write takes a `SapScope`. With `eventId`
 * it reads and writes that event's rows (`event_id = eventId`, year left null on
 * insert) and `year` only labels the response; without it, the annual
 * `event_id IS NULL` rows for `year`. The caller resolves the scope first, so an
 * event is never inferred from a year here.
 */

/** Resolved SAP scope. A bare number is the legacy year-only form. */
export interface SapScope {
  year?: number;
  eventId?: string;
}

interface ResolvedSapScope {
  year: number;
  eventId?: string;
}

async function resolveSapScope(orgId: string, scope: number | SapScope | undefined): Promise<ResolvedSapScope> {
  const input = typeof scope === "number" ? { year: scope } : (scope ?? {});
  if (input.eventId) {
    if (input.year === undefined) throw new ValidationError("A year label is required with eventId");
    return { year: input.year, eventId: input.eventId };
  }
  return { year: input.year ?? (await requireActiveSapYear(orgId)) };
}

type ScopedTable = typeof sapAllocations | typeof sapAssignments | typeof sapDayAllocations;

/** The event's rows, or the annual (`event_id IS NULL`) rows for the year. */
function inScope(table: ScopedTable, scope: ResolvedSapScope): SQL {
  return scope.eventId
    ? eq(table.eventId, scope.eventId)
    : (and(isNull(table.eventId), eq(table.year, scope.year)) as SQL);
}

/**
 * An id-keyed row: the event's when `eventId` is sent, else an annual row — of `year` when one was
 * requested, so a year-scoped annual request cannot reach another year's row by id.
 */
function rowScope(table: ScopedTable, scope: SapScope = {}): SQL {
  if (scope.eventId) return eq(table.eventId, scope.eventId);
  if (scope.year === undefined) return isNull(table.eventId);
  return and(isNull(table.eventId), eq(table.year, scope.year)) as SQL;
}

/** Event rows store no year (they may predate or straddle one); annual rows keep theirs. */
function scopeColumns(scope: ResolvedSapScope): { year: number | null; eventId: string | null } {
  return scope.eventId ? { year: null, eventId: scope.eventId } : { year: scope.year, eventId: null };
}

export async function requireActiveSapYear(orgId: string): Promise<number> {
  const active = await getActiveYear(orgId);
  if (!active) throw new ConflictError("No active camp year — set one in Bookkeeping first");
  return active.year;
}

function requireLegacyYear(year: number | null, label?: number): number {
  const value = year ?? label ?? null;
  if (value === null) throw new Error("Legacy SAP record is missing its year");
  return value;
}

/** An event day locks on its event whatever its stored year; an annual day on its year. */
type SapDayLockScope = { eventId: string } | { year: number };

function dayLockScope(scope: ResolvedSapScope): SapDayLockScope {
  return scope.eventId ? { eventId: scope.eventId } : { year: scope.year };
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
async function lockSapDayKey(tx: Tx, orgId: string, scope: SapDayLockScope, accessDate: string): Promise<void> {
  const key =
    "eventId" in scope
      ? `sap_day:${orgId}:event:${scope.eventId}:${accessDate}`
      : `sap_day:${orgId}:${scope.year}:${accessDate}`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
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
async function assertSapDayCapacity(tx: Tx, orgId: string, scope: ResolvedSapScope, accessDate: string): Promise<void> {
  // The caller already holds `lockSapDayKey` for this day: it takes the key before the event SHARE
  // and this row lock after it (context/knowledge/patterns/event-row-lock-order.md).
  const [day] = await tx
    .select({
      id: sapDayAllocations.id,
      slotsAvailable: sapDayAllocations.slotsAvailable,
    })
    .from(sapDayAllocations)
    .where(
      and(
        inScope(sapDayAllocations, scope),
        eq(sapDayAllocations.orgId, orgId),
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
      and(inScope(sapAssignments, scope), eq(sapAssignments.orgId, orgId), eq(sapAssignments.arrivalDate, accessDate)),
    );
  if ((assigned ?? 0) >= day.slotsAvailable) {
    throw new ConflictError(`No SAP slots remaining for ${accessDate}`);
  }
}

export interface SapAllocationSummary {
  year: number;
  /** The event the summary is for; null on the annual path. */
  eventId: string | null;
  totalAllocated: number;
  notes: string | null;
  totalAssigned: number;
}

/** Allocation + derived totals for the scope (default: the active camp year's annual rows). */
export async function getSapAllocation(orgId: string, selected?: number | SapScope): Promise<SapAllocationSummary> {
  const scope = await resolveSapScope(orgId, selected);
  const { year } = scope;

  const allocation = await dbAdmin.query.sapAllocations.findFirst({
    where: and(inScope(sapAllocations, scope), eq(sapAllocations.orgId, orgId)),
    columns: { totalAllocated: true, notes: true },
  });

  const [{ assigned }] = await dbAdmin
    .select({ assigned: sql<number>`count(*)::int` })
    .from(sapAssignments)
    .where(and(inScope(sapAssignments, scope), eq(sapAssignments.orgId, orgId)));

  return {
    year,
    eventId: scope.eventId ?? null,
    totalAllocated: allocation?.totalAllocated ?? 0,
    notes: allocation?.notes ?? null,
    totalAssigned: assigned ?? 0,
  };
}

export interface UpdateSapAllocationInput extends SapScope {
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
  const scope = await resolveSapScope(orgId, { year: input.year, eventId: input.eventId });
  const { year } = scope;

  // The archived check runs here, inside the write's transaction (ADR-132): the route's write-mode
  // resolve is only a pre-check, so an archive could commit between it and the write. Lock order:
  // org KEY SHARE (the insert's org foreign key), then the event SHARE, then the write.
  const assigned = await dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    await assertEventWritable(tx, orgId, scope.eventId ?? null);

    const [existing] = await tx
      .select({ id: sapAllocations.id })
      .from(sapAllocations)
      .where(and(inScope(sapAllocations, scope), eq(sapAllocations.orgId, orgId)))
      .limit(1);

    try {
      if (existing) {
        await tx
          .update(sapAllocations)
          .set({ totalAllocated: input.totalAllocated, notes: input.notes || null })
          .where(and(inScope(sapAllocations, scope), eq(sapAllocations.orgId, orgId)));
      } else {
        await tx.insert(sapAllocations).values({
          ...scopeColumns(scope),
          totalAllocated: input.totalAllocated,
          notes: input.notes || null,
          orgId,
        });
      }
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictError("Allocation for this year already exists");
      throw err;
    }

    const [{ assigned: total }] = await tx
      .select({ assigned: sql<number>`count(*)::int` })
      .from(sapAssignments)
      .where(and(inScope(sapAssignments, scope), eq(sapAssignments.orgId, orgId)));
    return total;
  });

  return {
    year,
    eventId: scope.eventId ?? null,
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
  eventId: string | null;
  accessDate: string;
  slotsAvailable: number;
  notes: string | null;
}

/** Day allocations for the scope (default: the active camp year's annual rows). */
export async function listSapDayAllocations(
  orgId: string,
  selected?: number | SapScope,
): Promise<SapDayAllocationRow[]> {
  const scope = await resolveSapScope(orgId, selected);
  const rows = await dbAdmin.query.sapDayAllocations.findMany({
    where: and(inScope(sapDayAllocations, scope), eq(sapDayAllocations.orgId, orgId)),
    orderBy: (table, { asc }) => [asc(table.accessDate)],
  });
  return rows.map((row) => ({
    id: row.id,
    year: requireLegacyYear(row.year, scope.year),
    eventId: row.eventId ?? null,
    accessDate: row.accessDate,
    slotsAvailable: row.slotsAvailable,
    notes: row.notes ?? null,
  }));
}

export interface UpsertSapDayAllocationInput extends SapScope {
  accessDate: string;
  slotsAvailable: number;
  notes?: string | null;
}

/**
 * Add a day allocation for `accessDate`, refusing a date that already has one with
 * `ConflictError`. The check runs under the same advisory lock as `upsertSapDayAllocation`, so it
 * holds against a concurrent add (an "add" must never rewrite an existing day).
 */
export function insertSapDayAllocation(
  orgId: string,
  input: UpsertSapDayAllocationInput,
): Promise<SapDayAllocationRow> {
  return upsertSapDayAllocation(orgId, input, undefined, { insertOnly: true });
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
  options: { insertOnly?: boolean } = {},
): Promise<SapDayAllocationRow> {
  const scope = await resolveSapScope(orgId, { year: input.year, eventId: input.eventId });
  const { year } = scope;

  return dbAdmin.transaction(async (tx) => {
    // Serialize with assignment creation on a not-yet-created day row, then lock
    // the row through the count + update below so a concurrent assignment insert
    // cannot slip in between them (PLA-1233) — `createSapAssignment` takes the
    // same advisory key and row lock before it inserts. The archived check sits between the two
    // (ADR-132): org KEY SHARE, day key, event SHARE, day row.
    await lockOrgKeyShare(tx, orgId);
    await lockSapDayKey(tx, orgId, dayLockScope(scope), input.accessDate);
    await assertEventWritable(tx, orgId, scope.eventId ?? null);
    const [existing] = await tx
      .select({ id: sapDayAllocations.id })
      .from(sapDayAllocations)
      .where(
        and(
          inScope(sapDayAllocations, scope),
          eq(sapDayAllocations.orgId, orgId),
          eq(sapDayAllocations.accessDate, input.accessDate),
        ),
      )
      .for("update")
      .limit(1);

    // Checked under the advisory lock, so two concurrent adds of one date cannot both pass: the
    // second sees the first's row and is refused instead of overwriting it.
    if (options.insertOnly && existing) throw new ConflictError("Day allocation for this date already exists");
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
          inScope(sapAssignments, scope),
          eq(sapAssignments.orgId, orgId),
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
            rowScope(sapDayAllocations, { eventId: scope.eventId }),
            eq(sapDayAllocations.id, existing.id),
            eq(sapDayAllocations.orgId, orgId),
          ),
        );

      return {
        id: existing.id,
        year,
        eventId: scope.eventId ?? null,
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
          ...scopeColumns(scope),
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
      eventId: scope.eventId ?? null,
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
  eventId: string | null;
  sapNumber: string | null;
  vehicleDescription: string | null;
  licensePlate: string | null;
  arrivalDate: string | null;
  notes: string | null;
}

function toAssignmentRow(
  row: {
    id: string;
    userId: string;
    year: number | null;
    eventId?: string | null;
    sapNumber: string | null;
    vehicleDescription: string | null;
    licensePlate: string | null;
    arrivalDate: string | null;
    notes: string | null;
  },
  yearLabel?: number,
): SapAssignmentRow {
  return {
    id: row.id,
    userId: row.userId,
    year: requireLegacyYear(row.year, yearLabel),
    eventId: row.eventId ?? null,
    sapNumber: row.sapNumber ?? null,
    vehicleDescription: row.vehicleDescription ?? null,
    licensePlate: row.licensePlate ?? null,
    arrivalDate: row.arrivalDate ?? null,
    notes: row.notes ?? null,
  };
}

/** SAP assignments for the scope (default: the active camp year's annual rows). */
export async function listSapAssignments(orgId: string, selected?: number | SapScope): Promise<SapAssignmentRow[]> {
  const scope = await resolveSapScope(orgId, selected);
  const rows = await dbAdmin.query.sapAssignments.findMany({
    where: and(inScope(sapAssignments, scope), eq(sapAssignments.orgId, orgId)),
  });
  return rows.map((row) => toAssignmentRow(row, scope.year));
}

export interface CreateSapAssignmentInput extends SapScope {
  userId: string;
  sapNumber?: string | null;
  vehicleDescription?: string | null;
  licensePlate?: string | null;
  arrivalDate?: string | null;
  notes?: string | null;
}

/**
 * Create a SAP assignment in the scope. `userId` must be a member of the org and, for an event,
 * a participant in it (the row's participant foreign key requires one).
 */
export async function createSapAssignment(orgId: string, input: CreateSapAssignmentInput): Promise<SapAssignmentRow> {
  const scope = await resolveSapScope(orgId, { year: input.year, eventId: input.eventId });

  return dbAdmin.transaction(async (tx) => {
    // Lock order (context/knowledge/patterns/event-row-lock-order.md): org KEY SHARE, the member's
    // profile, the day key, the event SHARE (ADR-132: the archived check, inside this transaction),
    // the participation, then the day row. The insert takes the profile and the participation
    // FOR KEY SHARE through its foreign keys; a registration holds the profile FOR UPDATE and then
    // waits for the event, so reaching the profile only at the insert, after the event, could
    // deadlock with it (40P01).
    // Postgres returns ids lowercase, while the REST schema accepts an uppercase UUID: normalize
    // once, so the lock result, the participation lookup and the insert all use one id.
    const userId = input.userId.toLowerCase();
    await lockOrgKeyShare(tx, orgId);
    const locked = await lockShelterProfiles(tx, orgId, [userId]);
    if (!locked.has(userId)) throw new NotFoundError("Member");
    if (input.arrivalDate) await lockSapDayKey(tx, orgId, dayLockScope(scope), input.arrivalDate);
    await assertEventWritable(tx, orgId, scope.eventId ?? null);
    if (scope.eventId) {
      // FOR KEY SHARE, the lock the insert's participant foreign key takes anyway: it keeps the row
      // from being deleted before the insert. Status is not checked, so nothing stronger is needed.
      const [participation] = await tx
        .select({ id: eventParticipations.id })
        .from(eventParticipations)
        .where(
          and(
            eq(eventParticipations.orgId, orgId),
            eq(eventParticipations.eventId, scope.eventId),
            eq(eventParticipations.profileId, userId),
          ),
        )
        .limit(1)
        .for("key share");
      if (!participation) throw new NotFoundError("Event participant");
    }
    // Serialize against a concurrent slot reduction for the same access day and
    // refuse an over-capacity insert (PLA-1233): `upsertSapDayAllocation` holds
    // the day key across its count + update, so it either sees this insert or runs
    // entirely before it, and the key makes this count authoritative.
    if (input.arrivalDate) {
      await assertSapDayCapacity(tx, orgId, scope, input.arrivalDate);
    }

    let row: typeof sapAssignments.$inferSelect | undefined;
    try {
      [row] = await tx
        .insert(sapAssignments)
        .values({
          userId,
          ...scopeColumns(scope),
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
    return toAssignmentRow(row, scope.year);
  });
}

export interface UpdateSapAssignmentInput {
  /** Reach an event's assignment; without it only annual rows match. */
  eventId?: string;
  /** Labels an event row's `year` in the response; on the annual path only that year's row matches. */
  year?: number;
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
      .select({
        id: sapAssignments.id,
        year: sapAssignments.year,
        eventId: sapAssignments.eventId,
        arrivalDate: sapAssignments.arrivalDate,
      })
      .from(sapAssignments)
      .where(and(rowScope(sapAssignments, input), eq(sapAssignments.id, assignmentId), eq(sapAssignments.orgId, orgId)))
      .for("update")
      .limit(1);
    if (!current) throw new NotFoundError("Assignment", assignmentId);

    // Row first, then the day key, then the event SHARE (ADR-132: the archived check, inside this
    // transaction), then the day row. The update changes no foreign-key column, so it needs no org
    // or profile lock (context/knowledge/patterns/event-row-lock-order.md).
    const nextArrival = updates.arrivalDate;
    const movesDay = Boolean(nextArrival && nextArrival !== current.arrivalDate);
    const scope = input.eventId
      ? { year: requireLegacyYear(current.year, input.year), eventId: input.eventId }
      : { year: requireLegacyYear(current.year) };
    if (movesDay && nextArrival) await lockSapDayKey(tx, orgId, dayLockScope(scope), nextArrival);
    await assertEventWritable(tx, orgId, current.eventId ?? null);
    if (movesDay && nextArrival) await assertSapDayCapacity(tx, orgId, scope, nextArrival);

    let row: typeof sapAssignments.$inferSelect | undefined;
    try {
      [row] = await tx
        .update(sapAssignments)
        .set(updates)
        .where(
          and(rowScope(sapAssignments, input), eq(sapAssignments.id, assignmentId), eq(sapAssignments.orgId, orgId)),
        )
        .returning();
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictError("SAP number is already in use");
      throw err;
    }

    if (!row) throw new NotFoundError("Assignment", assignmentId);
    return toAssignmentRow(row, input.year);
  });
}

export async function deleteSapAssignment(orgId: string, assignmentId: string, scope: SapScope = {}): Promise<void> {
  const where = and(
    rowScope(sapAssignments, scope),
    eq(sapAssignments.id, assignmentId),
    eq(sapAssignments.orgId, orgId),
  );
  await dbAdmin.transaction(async (tx) => {
    // The row, then its event SHARE (ADR-132: the archived check, inside this transaction), then the
    // delete. A delete makes no foreign-key check, so no org or profile lock comes first.
    const [row] = await tx
      .select({ eventId: sapAssignments.eventId })
      .from(sapAssignments)
      .where(where)
      .limit(1)
      .for("update");
    if (!row) throw new NotFoundError("Assignment", assignmentId);
    await assertEventWritable(tx, orgId, row.eventId ?? null);
    await tx.delete(sapAssignments).where(where);
  });
}

/**
 * Resolve a day by its tenant-scoped id; the stored year wins over active-year state. With
 * `eventId` only that event's day matches and `year` labels the response.
 */
export async function updateSapDayAllocation(
  orgId: string,
  id: string,
  input: { slotsAvailable: number; notes?: string | null; eventId?: string; year?: number },
): Promise<SapDayAllocationRow> {
  const { eventId, year, ...values } = input;
  const row = await dbAdmin.query.sapDayAllocations.findFirst({
    where: and(
      rowScope(sapDayAllocations, { eventId, year }),
      eq(sapDayAllocations.id, id),
      eq(sapDayAllocations.orgId, orgId),
    ),
    columns: { year: true, accessDate: true },
  });
  if (!row) throw new NotFoundError("Day allocation", id);
  return upsertSapDayAllocation(
    orgId,
    { ...values, year: requireLegacyYear(row.year, year), eventId, accessDate: row.accessDate },
    id,
  );
}

export async function deleteSapDayAllocation(orgId: string, id: string, scope: SapScope = {}): Promise<void> {
  const { eventId } = scope;
  await dbAdmin.transaction(async (tx) => {
    const row = await tx.query.sapDayAllocations.findFirst({
      where: and(rowScope(sapDayAllocations, scope), eq(sapDayAllocations.id, id), eq(sapDayAllocations.orgId, orgId)),
      columns: { year: true, eventId: true, accessDate: true },
    });
    if (!row) throw new NotFoundError("Day allocation", id);
    // An event day locks on the event key, matching its writers. Then the event SHARE (ADR-132: the
    // archived check, inside this transaction), then the delete. A delete makes no foreign-key
    // check, so no org lock comes first.
    const lockScope = eventId ? { eventId } : { year: requireLegacyYear(row.year) };
    await lockSapDayKey(tx, orgId, lockScope, row.accessDate);
    await assertEventWritable(tx, orgId, row.eventId ?? null);
    const deleted = await tx
      .delete(sapDayAllocations)
      .where(and(rowScope(sapDayAllocations, scope), eq(sapDayAllocations.id, id), eq(sapDayAllocations.orgId, orgId)))
      .returning({ id: sapDayAllocations.id });
    if (!deleted.length) throw new NotFoundError("Day allocation", id);
  });
}

/**
 * Members with their build arrival date. For an event, only its participants, with the event's
 * build arrival date; otherwise every member with the year's annual arrival.
 */
export async function getSapRoster(orgId: string, selected?: number | SapScope) {
  const scope = await resolveSapScope(orgId, selected);
  if (scope.eventId) return getEventSapRoster(orgId, scope.eventId);
  const { year } = scope;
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

/** Event roster: the event's participants, org-scoped on every join. */
async function getEventSapRoster(orgId: string, eventId: string) {
  return dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      role: profiles.role,
      status: profiles.status,
      buildArrivalDate: campParticipationDetails.buildArrivalDate,
    })
    .from(eventParticipations)
    .innerJoin(profiles, and(eq(profiles.id, eventParticipations.profileId), eq(profiles.orgId, orgId)))
    .leftJoin(
      campParticipationDetails,
      and(
        eq(campParticipationDetails.participationId, eventParticipations.id),
        eq(campParticipationDetails.orgId, orgId),
        eq(campParticipationDetails.eventId, eventId),
      ),
    )
    .where(and(eq(eventParticipations.orgId, orgId), eq(eventParticipations.eventId, eventId)));
}
