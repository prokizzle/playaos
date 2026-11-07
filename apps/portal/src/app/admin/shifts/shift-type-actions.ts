"use server";

import { dbAdmin } from "@playa-os/db/client";
import { campServices, shifts, shiftTypes } from "@playa-os/db/schema";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, sql } from "drizzle-orm";

import { requireShiftOperator } from "./shift-scope";

// Shift types are org-wide, so these actions take no event scope. They share the planner's gate
// (operations role); requireAdminContext alone let any delegated admin edit them by direct POST.

async function resolveServiceId(orgId: string, raw: string | null | undefined): Promise<string | null | undefined> {
  if (raw === undefined) return undefined;
  const serviceId = raw?.trim() ? raw.trim() : null;
  if (!serviceId) return null;
  const [row] = await dbAdmin
    .select({ id: campServices.id })
    .from(campServices)
    .where(and(eq(campServices.id, serviceId), eq(campServices.orgId, orgId)))
    .limit(1);
  if (!row) throw new ValidationError("Service not found in this camp");
  return serviceId;
}

export async function createShiftType(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireShiftOperator();

      const name = formData.get("name") as string;
      const description = formData.get("description") as string;
      const durationHours = parseFloat(formData.get("duration_hours") as string);
      if (!Number.isFinite(durationHours) || durationHours <= 0) {
        throw new ValidationError("Duration must be a positive number");
      }
      const serviceId = await resolveServiceId(orgId, formData.get("service_id") as string | null);

      await dbAdmin.insert(shiftTypes).values({
        name,
        description,
        durationHours: String(durationHours),
        orgId,
        serviceId: serviceId ?? null,
      });

      invalidate.adminShifts();
    },
    { action: "createShiftType" },
  );
}

export async function updateShiftType(
  shiftTypeId: string,
  updates: {
    name?: string;
    description?: string;
    duration_hours?: number;
    service_id?: string | null;
  },
) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireShiftOperator();

      if (updates.duration_hours !== undefined) {
        if (!Number.isFinite(updates.duration_hours) || updates.duration_hours <= 0) {
          throw new ValidationError("Duration must be a positive number");
        }
      }

      const serviceId = await resolveServiceId(orgId, updates.service_id);

      const updateValues = {
        ...(updates.name !== undefined && { name: updates.name }),
        ...(updates.description !== undefined && { description: updates.description }),
        ...(updates.duration_hours !== undefined && { durationHours: String(updates.duration_hours) }),
        ...(serviceId !== undefined && { serviceId }),
      };

      if (Object.keys(updateValues).length === 0) {
        throw new ValidationError("No fields to update");
      }

      await dbAdmin
        .update(shiftTypes)
        .set(updateValues)
        .where(and(eq(shiftTypes.id, shiftTypeId), eq(shiftTypes.orgId, orgId)));

      invalidate.adminShifts();
    },
    { action: "updateShiftType" },
  );
}

export async function deleteShiftType(shiftTypeId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireShiftOperator();

      // Check if any shifts use this type
      const usageCount = await dbAdmin
        .select({ count: sql<number>`count(*)::int` })
        .from(shifts)
        .where(and(eq(shifts.shiftTypeId, shiftTypeId), eq(shifts.orgId, orgId)));

      if (usageCount[0]?.count > 0) {
        throw new ConflictError(
          `Cannot delete: ${usageCount[0].count} shift(s) use this type. Delete those shifts first.`,
        );
      }

      await dbAdmin.delete(shiftTypes).where(and(eq(shiftTypes.id, shiftTypeId), eq(shiftTypes.orgId, orgId)));

      invalidate.adminShifts();
    },
    { action: "deleteShiftType" },
  );
}
