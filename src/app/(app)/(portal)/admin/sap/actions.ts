"use server";

import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { profiles, sapAllocations, sapAssignments, sapDayAllocations } from "@/lib/drizzle/schema/schema";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { getActiveYear } from "@/lib/queries/active-year";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date");
const slotsSchema = z.coerce.number().int().min(0);
const uuidSchema = z.string().uuid();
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

export async function addDayAllocation(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const year = await requireActiveYear(orgId);

      const data = parseOrThrow(addDaySchema, {
        accessDate: formData.get("accessDate"),
        slotsAvailable: formData.get("slotsAvailable"),
        notes: formData.get("notes"),
      });

      const existing = await db.query.sapDayAllocations.findFirst({
        where: and(eq(sapDayAllocations.year, year), eq(sapDayAllocations.accessDate, data.accessDate)),
        columns: { orgId: true },
      });
      if (existing && existing.orgId !== orgId) {
        throw new ConflictError("Day allocation for this date is held by another org");
      }
      if (existing && existing.orgId === orgId) {
        throw new ConflictError("Day allocation for this date already exists");
      }

      await db.insert(sapDayAllocations).values({
        year,
        accessDate: data.accessDate,
        slotsAvailable: data.slotsAvailable,
        notes: data.notes || null,
        orgId,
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

      await db.transaction(async (tx) => {
        const allocation = await tx.query.sapDayAllocations.findFirst({
          where: and(eq(sapDayAllocations.id, data.allocationId), eq(sapDayAllocations.orgId, orgId)),
          columns: { id: true, year: true, accessDate: true },
        });
        if (!allocation) throw new NotFoundError("Day allocation");

        const [{ assigned }] = await tx
          .select({ assigned: sql<number>`count(*)::int` })
          .from(sapAssignments)
          .where(
            and(
              eq(sapAssignments.orgId, orgId),
              eq(sapAssignments.year, allocation.year),
              eq(sapAssignments.arrivalDate, allocation.accessDate),
            ),
          );

        if (data.slotsAvailable < (assigned ?? 0)) {
          throw new ConflictError(`Cannot reduce slots below ${assigned} already-assigned SAPs for this day`);
        }

        await tx
          .update(sapDayAllocations)
          .set({ slotsAvailable: data.slotsAvailable, notes: data.notes || null })
          .where(and(eq(sapDayAllocations.id, data.allocationId), eq(sapDayAllocations.orgId, orgId)));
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

      await db.transaction(async (tx) => {
        const allocation = await tx.query.sapDayAllocations.findFirst({
          where: and(eq(sapDayAllocations.id, allocationId), eq(sapDayAllocations.orgId, orgId)),
          columns: { year: true, accessDate: true },
        });
        if (!allocation) throw new NotFoundError("Day allocation");

        const [{ assigned }] = await tx
          .select({ assigned: sql<number>`count(*)::int` })
          .from(sapAssignments)
          .where(
            and(
              eq(sapAssignments.orgId, orgId),
              eq(sapAssignments.year, allocation.year),
              eq(sapAssignments.arrivalDate, allocation.accessDate),
            ),
          );

        if ((assigned ?? 0) > 0) {
          throw new ConflictError(`Cannot delete: ${assigned} SAP assignments still reference this day`);
        }

        await tx
          .delete(sapDayAllocations)
          .where(and(eq(sapDayAllocations.id, allocationId), eq(sapDayAllocations.orgId, orgId)));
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
      const year = await requireActiveYear(orgId);

      const data = parseOrThrow(updateAllocationSchema, {
        totalAllocated: formData.get("totalAllocated"),
        notes: formData.get("notes"),
      });

      // FAIL-CLOSED across org boundary. The schema bug (sap_allocations.year
      // is the only unique column, no composite (org_id, year)) means a naive
      // onConflictDoUpdate would let admin in org B overwrite org A's row.
      // Pre-check by year and abort if a row exists for a different org.
      // Tracked as schema fix outside this PR (needs migration).
      const existing = await db.query.sapAllocations.findFirst({
        where: eq(sapAllocations.year, year),
        columns: { orgId: true },
      });
      if (existing && existing.orgId !== orgId) {
        throw new ConflictError("Allocation for this year is held by another org");
      }

      if (existing) {
        await db
          .update(sapAllocations)
          .set({ totalAllocated: data.totalAllocated, notes: data.notes || null })
          .where(and(eq(sapAllocations.year, year), eq(sapAllocations.orgId, orgId)));
      } else {
        await db.insert(sapAllocations).values({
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
      const year = await requireActiveYear(orgId);

      const data = parseOrThrow(createAssignmentSchema, {
        userId: formData.get("userId"),
        sapNumber: formData.get("sapNumber"),
        vehicleDescription: formData.get("vehicleDescription"),
        licensePlate: formData.get("licensePlate"),
        arrivalDate: formData.get("arrivalDate"),
        notes: formData.get("notes"),
      });

      const member = await db.query.profiles.findFirst({
        where: and(eq(profiles.id, data.userId), eq(profiles.orgId, orgId)),
        columns: { id: true },
      });
      if (!member) throw new NotFoundError("Member");

      await db.insert(sapAssignments).values({
        userId: data.userId,
        year,
        sapNumber: data.sapNumber || null,
        vehicleDescription: data.vehicleDescription || null,
        licensePlate: data.licensePlate || null,
        arrivalDate: data.arrivalDate || null,
        notes: data.notes || null,
        orgId,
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

      const updated = await db
        .update(sapAssignments)
        .set({
          sapNumber: data.sapNumber || null,
          vehicleDescription: data.vehicleDescription || null,
          licensePlate: data.licensePlate || null,
          arrivalDate: data.arrivalDate || null,
          notes: data.notes || null,
        })
        .where(and(eq(sapAssignments.id, data.assignmentId), eq(sapAssignments.orgId, orgId)))
        .returning({ id: sapAssignments.id });

      if (updated.length === 0) throw new NotFoundError("Assignment");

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

      const deleted = await db
        .delete(sapAssignments)
        .where(and(eq(sapAssignments.id, assignmentId), eq(sapAssignments.orgId, orgId)))
        .returning({ id: sapAssignments.id });

      if (deleted.length === 0) throw new NotFoundError("Assignment");

      invalidate.adminSap();
    },
    { action: "deleteAssignment" },
  );
}
