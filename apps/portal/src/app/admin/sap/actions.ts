"use server";

import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { profiles, sapAllocations, sapAssignments, sapDayAllocations } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date");
const slotsSchema = z.coerce.number().int().min(0);
const uuidSchema = z.string().uuid();
function requireLegacyYear(year: number | null): number {
  if (year === null) throw new ValidationError("Event-scoped SAP records require event-specific operations");
  return year;
}
const optionalDateSchema = z
  .string()
  .optional()
  .nullable()
  .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), { message: "Invalid date" });

const addDaySchema = z.object({
  accessDate: dateSchema,
  slotsAvailable: slotsSchema,
  notes: z.string().optional().nullable(),
});

const updateDaySchema = z.object({
  allocationId: uuidSchema,
  slotsAvailable: slotsSchema,
  notes: z.string().optional().nullable(),
});

const updateAllocationSchema = z.object({
  totalAllocated: z.coerce.number().int().min(0),
  notes: z.string().optional().nullable(),
});

const createAssignmentSchema = z.object({
  userId: uuidSchema,
  sapNumber: z.string().optional().nullable(),
  vehicleDescription: z.string().optional().nullable(),
  licensePlate: z.string().optional().nullable(),
  arrivalDate: optionalDateSchema,
  notes: z.string().optional().nullable(),
});

const updateAssignmentSchema = z.object({
  assignmentId: uuidSchema,
  sapNumber: z.string().optional().nullable(),
  vehicleDescription: z.string().optional().nullable(),
  licensePlate: z.string().optional().nullable(),
  arrivalDate: optionalDateSchema,
  notes: z.string().optional().nullable(),
});

function parseOrThrow<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) throw new ValidationError(r.error.issues.map((i) => i.message).join("; "));
  return r.data;
}

async function requireActiveYear(orgId: string): Promise<number> {
  const active = await getActiveYear(orgId);
  if (!active) throw new ConflictError("No active camp year — set one in Bookkeeping first");
  return active.year;
}

/**
 * Serialize every write keyed to a SAP access day on a transaction-scoped
 * advisory lock. Mirrors `lockSapDayKey` in
 * `@playa-os/portal-data/queries/sap`: a `SELECT ... FOR UPDATE` locks nothing
 * when the day row does not exist yet, so creating the first assignment and
 * adding the allocation must contend on a shared key instead (PLA-1233).
 */
async function lockSapDayKey(tx: Tx, orgId: string, year: number, accessDate: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`sap_day:${orgId}:${year}:${accessDate}`}))`);
}

/**
 * Lock this organization's day-allocation row, then refuse the write if
 * the day is already full.
 *
 * Mirrors `assertSapDayCapacity` in `@playa-os/portal-data/queries/sap`: the
 * slot-reduction check in `updateDayAllocation` counts assigned SAPs and then
 * rewrites `slotsAvailable`, so assignment writes must take the same row lock
 * or a concurrent insert can commit between the count and the update, leaving
 * `slotsAvailable` below the real assigned count (PLA-1233). The lock is keyed
 * by `(orgId, year, accessDate)` because allocations are scoped to an org.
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

export async function addDayAllocation(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      // V3: server derives year from active-year — ignore any form-injected year.
      const year = await requireActiveYear(orgId);

      const data = parseOrThrow(addDaySchema, {
        accessDate: formData.get("accessDate"),
        slotsAvailable: formData.get("slotsAvailable"),
        notes: formData.get("notes"),
      });

      // Serialize with assignment creation on this date (PLA-1233): both take
      // the same advisory key before reading/writing, so the count below cannot
      // go stale between the check and the insert.
      await dbAdmin.transaction(async (tx) => {
        await lockSapDayKey(tx, orgId, year, data.accessDate);

        // Check for an allocation for this org and date.
        const existing = await tx.query.sapDayAllocations.findFirst({
          where: and(
            isNull(sapDayAllocations.eventId),
            eq(sapDayAllocations.orgId, orgId),
            eq(sapDayAllocations.year, year),
            eq(sapDayAllocations.accessDate, data.accessDate),
          ),
          columns: { id: true },
        });
        if (existing) {
          throw new ConflictError("Day allocation for this date already exists");
        }

        // A previously-uncapped date can already carry assignments (free-date
        // entry on the assign form). Refuse a cap below that count rather than
        // storing `slotsAvailable` under the assigned count (PLA-1233).
        const [{ assigned }] = await tx
          .select({ assigned: sql<number>`count(*)::int` })
          .from(sapAssignments)
          .where(
            and(
              isNull(sapAssignments.eventId),
              eq(sapAssignments.orgId, orgId),
              eq(sapAssignments.year, year),
              eq(sapAssignments.arrivalDate, data.accessDate),
            ),
          );
        if (data.slotsAvailable < (assigned ?? 0)) {
          throw new ConflictError(`Cannot set slots below ${assigned} already-assigned SAPs for this day`);
        }

        await tx.insert(sapDayAllocations).values({
          year,
          accessDate: data.accessDate,
          slotsAvailable: data.slotsAvailable,
          notes: data.notes || null,
          orgId,
        });
      });

      invalidate.adminSap();
    },
    { action: "addDayAllocation" },
  );
}

export async function updateDayAllocation(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const data = parseOrThrow(updateDaySchema, {
        allocationId: formData.get("allocationId"),
        slotsAvailable: formData.get("slotsAvailable"),
        notes: formData.get("notes"),
      });

      // Fetch + count assignments for this day in a tx so the slots-vs-assigned
      // check + update is atomic (no race where a concurrent assignment slips in).
      await dbAdmin.transaction(async (tx) => {
        // Read the id's date to learn the advisory key, then acquire the key and
        // re-read the row under it: the first read is unlocked, so the row can be
        // deleted while we wait for the key.
        const [located] = await tx
          .select({ id: sapDayAllocations.id, year: sapDayAllocations.year, accessDate: sapDayAllocations.accessDate })
          .from(sapDayAllocations)
          .where(
            and(
              isNull(sapDayAllocations.eventId),
              eq(sapDayAllocations.id, data.allocationId),
              eq(sapDayAllocations.orgId, orgId),
            ),
          )
          .limit(1);
        if (!located) throw new NotFoundError("Day allocation");

        // Advisory key first, then row lock — same order as assertSapDayCapacity.
        await lockSapDayKey(tx, orgId, requireLegacyYear(located.year), located.accessDate);

        const [allocation] = await tx
          .select({ id: sapDayAllocations.id })
          .from(sapDayAllocations)
          .where(
            and(
              isNull(sapDayAllocations.eventId),
              eq(sapDayAllocations.id, data.allocationId),
              eq(sapDayAllocations.orgId, orgId),
            ),
          )
          .for("update")
          .limit(1);
        if (!allocation) throw new NotFoundError("Day allocation");

        const [{ assigned }] = await tx
          .select({ assigned: sql<number>`count(*)::int` })
          .from(sapAssignments)
          .where(
            and(
              isNull(sapAssignments.eventId),
              eq(sapAssignments.orgId, orgId),
              eq(sapAssignments.year, requireLegacyYear(located.year)),
              eq(sapAssignments.arrivalDate, located.accessDate),
            ),
          );

        if (data.slotsAvailable < (assigned ?? 0)) {
          throw new ConflictError(`Cannot reduce slots below ${assigned} already-assigned SAPs for this day`);
        }

        const updated = await tx
          .update(sapDayAllocations)
          .set({ slotsAvailable: data.slotsAvailable, notes: data.notes || null })
          .where(
            and(
              isNull(sapDayAllocations.eventId),
              eq(sapDayAllocations.id, data.allocationId),
              eq(sapDayAllocations.orgId, orgId),
            ),
          )
          .returning({ id: sapDayAllocations.id });
        if (updated.length === 0) throw new NotFoundError("Day allocation");
      });

      invalidate.adminSap();
    },
    { action: "updateDayAllocation" },
  );
}

export async function deleteDayAllocation(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const allocationId = parseOrThrow(uuidSchema, formData.get("allocationId"));

      // Block delete if assignments still reference this day (server-side
      // enforcement; the UI disable is bypassable).
      await dbAdmin.transaction(async (tx) => {
        // Locate the date first (unlocked), then take the day key and re-read the
        // row under it + a row lock, so a concurrent delete cannot leave us
        // deleting by a stale id.
        const [located] = await tx
          .select({ id: sapDayAllocations.id, year: sapDayAllocations.year, accessDate: sapDayAllocations.accessDate })
          .from(sapDayAllocations)
          .where(
            and(
              isNull(sapDayAllocations.eventId),
              eq(sapDayAllocations.id, allocationId),
              eq(sapDayAllocations.orgId, orgId),
            ),
          )
          .limit(1);
        if (!located) throw new NotFoundError("Day allocation");

        // Advisory key first, then row lock — same order as assertSapDayCapacity.
        await lockSapDayKey(tx, orgId, requireLegacyYear(located.year), located.accessDate);

        const [allocation] = await tx
          .select({ id: sapDayAllocations.id })
          .from(sapDayAllocations)
          .where(
            and(
              isNull(sapDayAllocations.eventId),
              eq(sapDayAllocations.id, allocationId),
              eq(sapDayAllocations.orgId, orgId),
            ),
          )
          .for("update")
          .limit(1);
        if (!allocation) throw new NotFoundError("Day allocation");

        const [{ assigned }] = await tx
          .select({ assigned: sql<number>`count(*)::int` })
          .from(sapAssignments)
          .where(
            and(
              isNull(sapAssignments.eventId),
              eq(sapAssignments.orgId, orgId),
              eq(sapAssignments.year, requireLegacyYear(located.year)),
              eq(sapAssignments.arrivalDate, located.accessDate),
            ),
          );

        if ((assigned ?? 0) > 0) {
          throw new ConflictError(`Cannot delete: ${assigned} SAP assignments still reference this day`);
        }

        const deleted = await tx
          .delete(sapDayAllocations)
          .where(
            and(
              isNull(sapDayAllocations.eventId),
              eq(sapDayAllocations.id, allocationId),
              eq(sapDayAllocations.orgId, orgId),
            ),
          )
          .returning({ id: sapDayAllocations.id });
        if (deleted.length === 0) throw new NotFoundError("Day allocation");
      });

      invalidate.adminSap();
    },
    { action: "deleteDayAllocation" },
  );
}

export async function updateAllocation(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      // V3: server derives year.
      const year = await requireActiveYear(orgId);

      const data = parseOrThrow(updateAllocationSchema, {
        totalAllocated: formData.get("totalAllocated"),
        notes: formData.get("notes"),
      });

      const existing = await dbAdmin.query.sapAllocations.findFirst({
        where: and(isNull(sapAllocations.eventId), eq(sapAllocations.orgId, orgId), eq(sapAllocations.year, year)),
        columns: { orgId: true },
      });

      if (existing) {
        await dbAdmin
          .update(sapAllocations)
          .set({ totalAllocated: data.totalAllocated, notes: data.notes || null })
          .where(and(isNull(sapAllocations.eventId), eq(sapAllocations.year, year), eq(sapAllocations.orgId, orgId)));
      } else {
        await dbAdmin.insert(sapAllocations).values({
          year,
          totalAllocated: data.totalAllocated,
          notes: data.notes || null,
          orgId,
        });
      }

      invalidate.adminSap();
    },
    { action: "updateAllocation" },
  );
}

export async function createAssignment(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      // V3: server derives year.
      const year = await requireActiveYear(orgId);

      const data = parseOrThrow(createAssignmentSchema, {
        userId: formData.get("userId"),
        sapNumber: formData.get("sapNumber"),
        vehicleDescription: formData.get("vehicleDescription"),
        licensePlate: formData.get("licensePlate"),
        arrivalDate: formData.get("arrivalDate"),
        notes: formData.get("notes"),
      });

      // Verify the userId actually belongs to this org. Without this check,
      // any UUID would create an orphan / cross-org SAP assignment.
      const member = await dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, data.userId), eq(profiles.orgId, orgId)),
        columns: { id: true },
      });
      if (!member) throw new NotFoundError("Member");

      await dbAdmin.transaction(async (tx) => {
        // Lock the day row and refuse an over-capacity insert, so a concurrent
        // `updateDayAllocation` either counts this assignment or runs before it —
        // never between its count and its slot update (PLA-1233).
        if (data.arrivalDate) {
          await assertSapDayCapacity(tx, orgId, year, data.arrivalDate);
        }

        await tx.insert(sapAssignments).values({
          userId: data.userId,
          year,
          sapNumber: data.sapNumber || null,
          vehicleDescription: data.vehicleDescription || null,
          licensePlate: data.licensePlate || null,
          arrivalDate: data.arrivalDate || null,
          notes: data.notes || null,
          orgId,
        });
      });

      invalidate.adminSap();
    },
    { action: "createAssignment" },
  );
}

export async function updateAssignment(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const data = parseOrThrow(updateAssignmentSchema, {
        assignmentId: formData.get("assignmentId"),
        sapNumber: formData.get("sapNumber"),
        vehicleDescription: formData.get("vehicleDescription"),
        licensePlate: formData.get("licensePlate"),
        arrivalDate: formData.get("arrivalDate"),
        notes: formData.get("notes"),
      });

      await dbAdmin.transaction(async (tx) => {
        // Lock the assignment to read its year + current arrival date, then
        // capacity-check a move onto a different day under the same lock the day
        // writes take (PLA-1233).
        const [current] = await tx
          .select({ id: sapAssignments.id, year: sapAssignments.year, arrivalDate: sapAssignments.arrivalDate })
          .from(sapAssignments)
          .where(
            and(
              isNull(sapAssignments.eventId),
              eq(sapAssignments.id, data.assignmentId),
              eq(sapAssignments.orgId, orgId),
            ),
          )
          .for("update")
          .limit(1);
        if (!current) throw new NotFoundError("Assignment");

        const nextArrival = data.arrivalDate || null;
        if (nextArrival && nextArrival !== current.arrivalDate) {
          await assertSapDayCapacity(tx, orgId, requireLegacyYear(current.year), nextArrival);
        }

        const updated = await tx
          .update(sapAssignments)
          .set({
            sapNumber: data.sapNumber || null,
            vehicleDescription: data.vehicleDescription || null,
            licensePlate: data.licensePlate || null,
            arrivalDate: data.arrivalDate || null,
            notes: data.notes || null,
          })
          .where(
            and(
              isNull(sapAssignments.eventId),
              eq(sapAssignments.id, data.assignmentId),
              eq(sapAssignments.orgId, orgId),
            ),
          )
          .returning({ id: sapAssignments.id });

        if (updated.length === 0) throw new NotFoundError("Assignment");
      });

      invalidate.adminSap();
    },
    { action: "updateAssignment" },
  );
}

export async function deleteAssignment(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const assignmentId = parseOrThrow(uuidSchema, formData.get("assignmentId"));

      const deleted = await dbAdmin
        .delete(sapAssignments)
        .where(
          and(isNull(sapAssignments.eventId), eq(sapAssignments.id, assignmentId), eq(sapAssignments.orgId, orgId)),
        )
        .returning({ id: sapAssignments.id });

      if (deleted.length === 0) throw new NotFoundError("Assignment");

      invalidate.adminSap();
    },
    { action: "deleteAssignment" },
  );
}
