"use server";

import { dbAdmin } from "@playa-os/db/client";
import { shifts, shiftTypes } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, sql } from "drizzle-orm";

export async function createShiftType(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const name = formData.get("name") as string;
      const description = formData.get("description") as string;
      const durationHours = parseFloat(formData.get("duration_hours") as string);
      if (!Number.isFinite(durationHours) || durationHours <= 0) {
        throw new ValidationError("Duration must be a positive number");
      }

      await dbAdmin.insert(shiftTypes).values({
        name,
        description,
        durationHours: String(durationHours),
        orgId,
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
  },
) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      if (updates.duration_hours !== undefined) {
        if (!Number.isFinite(updates.duration_hours) || updates.duration_hours <= 0) {
          throw new ValidationError("Duration must be a positive number");
        }
      }

      const updateValues = {
        ...(updates.name !== undefined && { name: updates.name }),
        ...(updates.description !== undefined && { description: updates.description }),
        ...(updates.duration_hours !== undefined && { durationHours: String(updates.duration_hours) }),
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
      const { orgId } = await requireAdminContext();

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
