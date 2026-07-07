"use server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles, sapAllocations, sapAssignments, sapDayAllocations } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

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
      // V3: server derives year from active-year — ignore any form-injected year.
      const year = await requireActiveYear(orgId);

      const data = parseOrThrow(addDaySchema, {
        accessDate: formData.get("accessDate"),
        slotsAvailable: formData.get("slotsAvailable"),
        notes: formData.get("notes"),
      });

      // Pre-check: sap_day_allocations has a global UNIQUE(year, access_date)
      // (no org_id in the constraint). Cross-tenant collision would otherwise
      // surface as a raw DB error. Fail-closed if any row exists for this
      // (year, accessDate) and it belongs to a different org.
      const existing = await dbAdmin.query.sapDayAllocations.findFirst({
        where: and(eq(sapDayAllocations.year, year), eq(sapDayAllocations.accessDate, data.accessDate)),
        columns: { orgId: true },
      });
      if (existing && existing.orgId !== orgId) {
        throw new ConflictError("Day allocation for this date is held by another org");
      }
      if (existing && existing.orgId === orgId) {
        throw new ConflictError("Day allocation for this date already exists");
      }

      await dbAdmin.insert(sapDayAllocations).values({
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

      // Fetch + count assignments for this day in a tx so the slots-vs-assigned
      // check + update is atomic (no race where a concurrent assignment slips in).
      await dbAdmin.transaction(async (tx) => {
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

      // Block delete if assignments still reference this day (server-side
      // enforcement; the UI disable is bypassable).
      await dbAdmin.transaction(async (tx) => {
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
      // V3: server derives year.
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
      const existing = await dbAdmin.query.sapAllocations.findFirst({
        where: eq(sapAllocations.year, year),
        columns: { orgId: true },
      });
      if (existing && existing.orgId !== orgId) {
        throw new ConflictError("Allocation for this year is held by another org");
      }

      if (existing) {
        await dbAdmin
          .update(sapAllocations)
          .set({ totalAllocated: data.totalAllocated, notes: data.notes || null })
          .where(and(eq(sapAllocations.year, year), eq(sapAllocations.orgId, orgId)));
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

      await dbAdmin.insert(sapAssignments).values({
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

      const updated = await dbAdmin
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

      const deleted = await dbAdmin
        .delete(sapAssignments)
        .where(and(eq(sapAssignments.id, assignmentId), eq(sapAssignments.orgId, orgId)))
        .returning({ id: sapAssignments.id });

      if (deleted.length === 0) throw new NotFoundError("Assignment");

      invalidate.adminSap();
    },
    { action: "deleteAssignment" },
  );
}
