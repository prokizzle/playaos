"use server";

import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { sapAssignments, sapDayAllocations } from "@playa-os/db/schema";
import { assertEventWritable } from "@playa-os/portal-data/org/event-writable";
import {
  createSapAssignment,
  deleteSapAssignment,
  insertSapDayAllocation,
  updateSapAllocation,
  updateSapAssignment,
  updateSapDayAllocation,
} from "@playa-os/portal-data/queries/sap";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, isNull, type SQL, sql } from "drizzle-orm";
import { z } from "zod";

import { requireOperationsScope } from "@/lib/operations-event-scope";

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

/**
 * Every action takes the scope token its page rendered (ADR-132, playa-0i3qp.11.2.12) and
 * re-authorizes it under the operations gate. Writes go through the shared SAP queries with that
 * scope, so an event's rows carry its `event_id` and an annual write keeps the scope's year; a
 * row of another event or year is reported missing.
 */
interface AdminSapScope {
  year: number;
  eventId?: string;
}

async function requireSapScope(scopeToken: unknown): Promise<{ orgId: string; scope: AdminSapScope }> {
  const { orgId, scope } = await requireOperationsScope(scopeToken);
  return {
    orgId,
    scope: scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year },
  };
}

function inScope(table: typeof sapAssignments | typeof sapDayAllocations, scope: AdminSapScope): SQL {
  return scope.eventId
    ? eq(table.eventId, scope.eventId)
    : (and(isNull(table.eventId), eq(table.year, scope.year)) as SQL);
}

/**
 * The same day key as the shared SAP queries' `lockSapDayKey`: an event day locks on its event,
 * an annual day on its year, so this delete serializes with their assignment and day writes.
 */
async function lockSapDayKey(tx: Tx, orgId: string, scope: AdminSapScope, accessDate: string): Promise<void> {
  const key = scope.eventId
    ? `sap_day:${orgId}:event:${scope.eventId}:${accessDate}`
    : `sap_day:${orgId}:${scope.year}:${accessDate}`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
}

export async function addDayAllocation(scopeToken: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireSapScope(scopeToken);
      const data = parseOrThrow(addDaySchema, {
        accessDate: formData.get("accessDate"),
        slotsAvailable: formData.get("slotsAvailable"),
        notes: formData.get("notes"),
      });

      // "Add" never rewrites an existing day. The insert-only writer checks for one under the day's
      // advisory lock, so two concurrent adds cannot both pass a pre-check and overwrite each other;
      // it also refuses a cap below the day's assigned count (PLA-1233).
      await insertSapDayAllocation(orgId, { ...scope, ...data });

      invalidate.adminSap();
    },
    { action: "addDayAllocation" },
  );
}

export async function updateDayAllocation(scopeToken: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireSapScope(scopeToken);
      const data = parseOrThrow(updateDaySchema, {
        allocationId: formData.get("allocationId"),
        slotsAvailable: formData.get("slotsAvailable"),
        notes: formData.get("notes"),
      });

      await updateSapDayAllocation(orgId, data.allocationId, {
        ...scope,
        slotsAvailable: data.slotsAvailable,
        notes: data.notes,
      });

      invalidate.adminSap();
    },
    { action: "updateDayAllocation" },
  );
}

/**
 * Kept here rather than delegated: the shared `deleteSapDayAllocation` does not refuse a day that
 * assignments still reference (that guard moves into it with the shelter bead, playa-0i3qp.11.5).
 */
export async function deleteDayAllocation(scopeToken: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireSapScope(scopeToken);
      const allocationId = parseOrThrow(uuidSchema, formData.get("allocationId"));

      await dbAdmin.transaction(async (tx) => {
        // Locate the date first (unlocked), then take the day key and re-read the
        // row under it + a row lock, so a concurrent delete cannot leave us
        // deleting by a stale id.
        const [located] = await tx
          .select({ id: sapDayAllocations.id, accessDate: sapDayAllocations.accessDate })
          .from(sapDayAllocations)
          .where(
            and(
              inScope(sapDayAllocations, scope),
              eq(sapDayAllocations.id, allocationId),
              eq(sapDayAllocations.orgId, orgId),
            ),
          )
          .limit(1);
        if (!located) throw new NotFoundError("Day allocation");

        // Advisory key, then the event SHARE (ADR-132: the archived check, inside this transaction;
        // the scope resolve above is only a pre-check), then the row lock — the shared SAP writers'
        // order. A delete makes no foreign-key check, so no org lock comes first.
        await lockSapDayKey(tx, orgId, scope, located.accessDate);
        await assertEventWritable(tx, orgId, scope.eventId ?? null);

        const [allocation] = await tx
          .select({ id: sapDayAllocations.id })
          .from(sapDayAllocations)
          .where(
            and(
              inScope(sapDayAllocations, scope),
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
              inScope(sapAssignments, scope),
              eq(sapAssignments.orgId, orgId),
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
              inScope(sapDayAllocations, scope),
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

export async function updateAllocation(scopeToken: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireSapScope(scopeToken);
      const data = parseOrThrow(updateAllocationSchema, {
        totalAllocated: formData.get("totalAllocated"),
        notes: formData.get("notes"),
      });

      await updateSapAllocation(orgId, { ...scope, ...data });

      invalidate.adminSap();
    },
    { action: "updateAllocation" },
  );
}

export async function createAssignment(scopeToken: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireSapScope(scopeToken);
      const data = parseOrThrow(createAssignmentSchema, {
        userId: formData.get("userId"),
        sapNumber: formData.get("sapNumber"),
        vehicleDescription: formData.get("vehicleDescription"),
        licensePlate: formData.get("licensePlate"),
        arrivalDate: formData.get("arrivalDate"),
        notes: formData.get("notes"),
      });

      // The shared writer checks the member belongs to this org (and, for an event, takes part in
      // it), then capacity-checks the arrival day under the day lock (PLA-1233).
      await createSapAssignment(orgId, { ...scope, ...data });

      invalidate.adminSap();
    },
    { action: "createAssignment" },
  );
}

export async function updateAssignment(scopeToken: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireSapScope(scopeToken);
      const { assignmentId, ...fields } = parseOrThrow(updateAssignmentSchema, {
        assignmentId: formData.get("assignmentId"),
        sapNumber: formData.get("sapNumber"),
        vehicleDescription: formData.get("vehicleDescription"),
        licensePlate: formData.get("licensePlate"),
        arrivalDate: formData.get("arrivalDate"),
        notes: formData.get("notes"),
      });

      // The form posts every field, so each one is written (an empty field clears it).
      await updateSapAssignment(orgId, assignmentId, {
        ...scope,
        sapNumber: fields.sapNumber ?? null,
        vehicleDescription: fields.vehicleDescription ?? null,
        licensePlate: fields.licensePlate ?? null,
        arrivalDate: fields.arrivalDate ?? null,
        notes: fields.notes ?? null,
      });

      invalidate.adminSap();
    },
    { action: "updateAssignment" },
  );
}

export async function deleteAssignment(scopeToken: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireSapScope(scopeToken);
      const assignmentId = parseOrThrow(uuidSchema, formData.get("assignmentId"));

      await deleteSapAssignment(orgId, assignmentId, scope);

      invalidate.adminSap();
    },
    { action: "deleteAssignment" },
  );
}
