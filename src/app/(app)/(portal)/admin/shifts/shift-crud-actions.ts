"use server";

import { and, eq } from "drizzle-orm";

import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { shiftSignups, shifts, shiftTypes } from "@/lib/drizzle/schema/schema";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { withErrorHandling } from "@/lib/errors/handler";

export async function createShift(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      const shiftTypeId = formData.get("shift_type_id") as string;
      const shiftDate = formData.get("shift_date") as string;
      const startTime = formData.get("start_time") as string;
      const endTime = formData.get("end_time") as string;
      const maxSlots = parseInt(formData.get("max_slots") as string, 10);
      const notes = formData.get("notes") as string;
      const year = Number(shiftDate.slice(0, 4));

      const shiftType = await db.query.shiftTypes.findFirst({
        where: and(eq(shiftTypes.id, shiftTypeId), eq(shiftTypes.orgId, orgId)),
        columns: { id: true },
      });
      if (!shiftType) throw new NotFoundError("Shift type");

      await db.insert(shifts).values({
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
      const { orgId } = await requireOrgContext();

      const shiftType = await db.query.shiftTypes.findFirst({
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

      await db.insert(shifts).values(shiftValues);

      invalidate.adminShifts();
    },
    { action: "bulkCreateShifts" },
  );
}

export async function deleteShift(shiftId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      // Verify shift exists in this org before deleting
      const shift = await db.query.shifts.findFirst({
        where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)),
        columns: { id: true },
      });
      if (!shift) throw new NotFoundError("Shift");

      // Delete signups first to prevent orphaned data, then the shift
      await db.delete(shiftSignups).where(and(eq(shiftSignups.shiftId, shiftId), eq(shiftSignups.orgId, orgId)));
      await db.delete(shifts).where(and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)));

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
      const { orgId } = await requireOrgContext();

      const updateValues: Record<string, unknown> = {};
      if (updates.max_slots !== undefined) updateValues.maxSlots = updates.max_slots;
      if (updates.notes !== undefined) updateValues.notes = updates.notes;
      if (updates.start_time !== undefined) updateValues.startTime = updates.start_time;
      if (updates.end_time !== undefined) updateValues.endTime = updates.end_time;

      if (Object.keys(updateValues).length === 0) {
        throw new ValidationError("No fields to update");
      }

      await db
        .update(shifts)
        .set(updateValues)
        .where(and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)));

      invalidate.adminShifts();
    },
    { action: "updateShift" },
  );
}
