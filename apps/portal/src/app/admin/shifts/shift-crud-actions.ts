"use server";

import { dbAdmin } from "@playa-os/db/client";
import { shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

export async function createShift(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const shiftTypeId = formData.get("shift_type_id") as string;
      const shiftDate = formData.get("shift_date") as string;
      const startTime = formData.get("start_time") as string;
      const endTime = formData.get("end_time") as string;
      const maxSlots = parseInt(formData.get("max_slots") as string, 10);
      const notes = formData.get("notes") as string;
      const year = Number(shiftDate.slice(0, 4));

      validateMaxSlots(maxSlots);
      validateTimeRange(startTime, endTime);

      const shiftType = await dbAdmin.query.shiftTypes.findFirst({
        where: and(eq(shiftTypes.id, shiftTypeId), eq(shiftTypes.orgId, orgId)),
        columns: { id: true },
      });
      if (!shiftType) throw new NotFoundError("Shift type");

      await dbAdmin.insert(shifts).values({
        shiftTypeId,
        shiftDate,
        startTime,
        endTime,
        maxSlots,
        notes,
        year,
        orgId,
      });

      invalidate.adminShifts();
    },
    { action: "createShift" },
  );
}

export async function bulkCreateShifts(
  shiftTypeId: string,
  dates: string[],
  startTime: string,
  endTime: string,
  maxSlots: number,
) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const shiftType = await dbAdmin.query.shiftTypes.findFirst({
        where: and(eq(shiftTypes.id, shiftTypeId), eq(shiftTypes.orgId, orgId)),
        columns: { id: true },
      });
      if (!shiftType) throw new NotFoundError("Shift type");

      const shiftValues = dates.map((date) => ({
        shiftTypeId,
        shiftDate: date,
        startTime,
        endTime,
        maxSlots,
        year: Number(date.slice(0, 4)),
        orgId,
      }));

      await dbAdmin.insert(shifts).values(shiftValues);

      invalidate.adminShifts();
    },
    { action: "bulkCreateShifts" },
  );
}

export async function deleteShift(shiftId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      // Verify shift exists in this org before deleting
      const shift = await dbAdmin.query.shifts.findFirst({
        where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)),
        columns: { id: true },
      });
      if (!shift) throw new NotFoundError("Shift");

      // Delete signups first to prevent orphaned data, then the shift
      await dbAdmin.delete(shiftSignups).where(and(eq(shiftSignups.shiftId, shiftId), eq(shiftSignups.orgId, orgId)));
      await dbAdmin.delete(shifts).where(and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)));

      invalidate.adminShifts();
    },
    { action: "deleteShift" },
  );
}

export async function updateShift(
  shiftId: string,
  updates: { max_slots?: number; notes?: string; start_time?: string; end_time?: string },
) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      if (updates.max_slots !== undefined) {
        validateMaxSlots(updates.max_slots);
      }
      if (updates.start_time !== undefined && updates.end_time !== undefined) {
        validateTimeRange(updates.start_time, updates.end_time);
      }

      const updateValues = {
        ...(updates.max_slots !== undefined && { maxSlots: updates.max_slots }),
        ...(updates.notes !== undefined && { notes: updates.notes }),
        ...(updates.start_time !== undefined && { startTime: updates.start_time }),
        ...(updates.end_time !== undefined && { endTime: updates.end_time }),
      };

      if (Object.keys(updateValues).length === 0) {
        throw new ValidationError("No fields to update");
      }

      await dbAdmin
        .update(shifts)
        .set(updateValues)
        .where(and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)));

      invalidate.adminShifts();
    },
    { action: "updateShift" },
  );
}

function validateMaxSlots(maxSlots: number) {
  if (!Number.isFinite(maxSlots) || maxSlots < 1) {
    throw new ValidationError("Max slots must be at least 1");
  }
}

function validateTimeRange(startTime: string, endTime: string) {
  if (startTime >= endTime) {
    throw new ValidationError("End time must be after start time");
  }
}
