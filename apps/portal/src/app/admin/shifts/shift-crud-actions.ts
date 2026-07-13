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

      validateShiftDate(shiftDate);
      validateMaxSlots(maxSlots);
      validateTimeRange(startTime, endTime);

      // Derive year only after the date is validated.
      const year = Number(shiftDate.slice(0, 4));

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

// This file is "use server": it may only export async functions, so the window type and the cap
// are module-local (nothing outside imports them — the dialog has its own copy).
interface BulkShiftWindow {
  startTime: string;
  endTime: string;
  maxSlots: number;
}

// One dbAdmin.insert binds ~7 params per row; keep dates × windows well under Postgres's
// 65535 bind-param ceiling and cap accidental/abusive mass inserts (this path is admin-gated).
const MAX_BULK_SHIFTS = 500;

// Server-side format guards. The UI sends valid <input type="date"/"time"> values, but these actions
// are a boundary too — a direct call must not slip malformed strings into date.slice() / lexicographic
// time comparisons (which would silently produce a NaN year or a wrong ordering result).
const SHIFT_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SHIFT_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function bulkCreateShifts(shiftTypeId: string, dates: string[], windows: BulkShiftWindow[]) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      if (dates.length === 0) throw new ValidationError("Select at least one date");
      if (windows.length === 0) throw new ValidationError("Add at least one time window");
      if (dates.length * windows.length > MAX_BULK_SHIFTS) {
        throw new ValidationError(`Too many shifts to create at once (max ${MAX_BULK_SHIFTS})`);
      }

      for (const date of dates) validateShiftDate(date);
      for (const window of windows) {
        validateMaxSlots(window.maxSlots);
        validateTimeRange(window.startTime, window.endTime);
      }

      // The dialog blocks duplicate windows client-side, but the server is the real boundary
      // (a direct action call could pass them) — reject them so we never silently double-insert.
      const uniqueSlots = new Set(windows.map((window) => `${window.startTime}-${window.endTime}`));
      if (uniqueSlots.size !== windows.length) {
        throw new ValidationError("Remove duplicate time windows (two windows share the same start and end time)");
      }

      const shiftType = await dbAdmin.query.shiftTypes.findFirst({
        where: and(eq(shiftTypes.id, shiftTypeId), eq(shiftTypes.orgId, orgId)),
        columns: { id: true },
      });
      if (!shiftType) throw new NotFoundError("Shift type");

      // One shift per (date × window): the same set of time windows applied to every selected date.
      const shiftValues = dates.flatMap((date) =>
        windows.map((window) => ({
          shiftTypeId,
          shiftDate: date,
          startTime: window.startTime,
          endTime: window.endTime,
          maxSlots: window.maxSlots,
          year: Number(date.slice(0, 4)),
          orgId,
        })),
      );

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
  if (!SHIFT_TIME_RE.test(startTime) || !SHIFT_TIME_RE.test(endTime)) {
    throw new ValidationError("Time must be in HH:MM (24h) format");
  }
  if (startTime >= endTime) {
    throw new ValidationError("End time must be after start time");
  }
}

function validateShiftDate(date: string) {
  if (!SHIFT_DATE_RE.test(date)) {
    throw new ValidationError("Date must be in YYYY-MM-DD format");
  }
}
