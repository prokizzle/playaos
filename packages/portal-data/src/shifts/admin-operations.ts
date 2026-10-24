import { lockShiftRows, removeShiftSignupAsAdmin, updateShift } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { and, eq, inArray, sql } from "drizzle-orm";

export type ShiftAdminOperation =
  | { action: "create_type"; name: string; description?: string; durationHours: number }
  | { action: "update_type"; id: string; name?: string; description?: string; durationHours?: number }
  | { action: "delete_type"; id: string }
  | {
      action: "create_shift";
      shiftTypeId: string;
      shiftDate: string;
      startTime: string;
      endTime: string;
      maxSlots: number;
      notes?: string;
    }
  | { action: "update_shift"; id: string; maxSlots?: number; notes?: string; startTime?: string; endTime?: string }
  | { action: "delete_shift"; id: string }
  | {
      action: "bulk_create";
      shiftTypeId: string;
      dates: string[];
      startTime: string;
      endTime: string;
      maxSlots: number;
    }
  | { action: "clear_day"; date: string }
  | { action: "copy_day"; sourceDate: string; targetDate: string; publish?: boolean }
  | { action: "remove_signup"; id: string }
  | { action: "signup_role"; id: string; role: string };

export interface ShiftAdminOperationResult {
  id?: string;
  createdCount?: number;
  deletedCount?: number;
  copiedCount?: number;
  skippedCount?: number;
}
export class ShiftAdminOperationError extends Error {
  constructor(
    public code: "not_found" | "conflict" | "validation",
    message: string,
  ) {
    super(message);
  }
}

/** Administrative planner writes are atomic, with tenant checks inside the same transaction. */
export async function runShiftAdminOperation(
  orgId: string,
  operation: ShiftAdminOperation,
): Promise<ShiftAdminOperationResult> {
  return dbAdmin.transaction(async (tx) => {
    if (operation.action === "create_type") {
      const [row] = await tx
        .insert(shiftTypes)
        .values({
          orgId,
          name: operation.name,
          description: operation.description,
          durationHours: String(operation.durationHours),
        })
        .returning({ id: shiftTypes.id });
      return { id: row.id };
    }
    if (operation.action === "update_type" || operation.action === "delete_type") {
      const type = await tx.query.shiftTypes.findFirst({
        where: and(eq(shiftTypes.id, operation.id), eq(shiftTypes.orgId, orgId)),
      });
      if (!type) throw new ShiftAdminOperationError("not_found", "Shift type not found");
      if (operation.action === "update_type") {
        const { action: _action, id: _id, durationHours, ...fields } = operation;
        await tx
          .update(shiftTypes)
          .set({ ...fields, ...(durationHours === undefined ? {} : { durationHours: String(durationHours) }) })
          .where(and(eq(shiftTypes.id, operation.id), eq(shiftTypes.orgId, orgId)));
      } else {
        const [usage] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(shifts)
          .where(and(eq(shifts.shiftTypeId, operation.id), eq(shifts.orgId, orgId)));
        if (usage.count > 0)
          throw new ShiftAdminOperationError(
            "conflict",
            `Cannot delete: ${usage.count} shift(s) use this type. Delete those shifts first.`,
          );
        await tx.delete(shiftTypes).where(and(eq(shiftTypes.id, operation.id), eq(shiftTypes.orgId, orgId)));
      }
      return { id: operation.id };
    }
    if (operation.action === "create_shift" || operation.action === "bulk_create") {
      const type = await tx.query.shiftTypes.findFirst({
        where: and(eq(shiftTypes.id, operation.shiftTypeId), eq(shiftTypes.orgId, orgId)),
      });
      if (!type) throw new ShiftAdminOperationError("not_found", "Shift type not found");
      if (operation.endTime <= operation.startTime)
        throw new ShiftAdminOperationError("validation", "End time must be after start time");
      const dates = operation.action === "create_shift" ? [operation.shiftDate] : operation.dates;
      const rows = await tx
        .insert(shifts)
        .values(
          dates.map((date) => ({
            orgId,
            shiftTypeId: operation.shiftTypeId,
            shiftDate: date,
            year: Number(date.slice(0, 4)),
            startTime: operation.startTime,
            endTime: operation.endTime,
            maxSlots: operation.maxSlots,
            ...(operation.action === "create_shift" ? { notes: operation.notes } : {}),
          })),
        )
        .returning({ id: shifts.id });
      return { ...(rows.length === 1 ? { id: rows[0].id } : {}), createdCount: rows.length };
    }
    if (operation.action === "update_shift") {
      if (!(await lockShiftRows(tx, orgId, [operation.id])).length)
        throw new ShiftAdminOperationError("not_found", "Shift not found");
      const shift = await tx.query.shifts.findFirst({
        where: and(eq(shifts.id, operation.id), eq(shifts.orgId, orgId)),
      });
      if (!shift) throw new ShiftAdminOperationError("not_found", "Shift not found");
      const start = operation.startTime ?? shift.startTime;
      const end = operation.endTime ?? shift.endTime;
      if (start && end && end <= start)
        throw new ShiftAdminOperationError("validation", "End time must be after start time");
      const { action: _action, id: _id, ...fields } = operation;
      if (!(await updateShift(operation.id, orgId, fields, tx)))
        throw new ShiftAdminOperationError("not_found", "Shift not found");
      return { id: operation.id };
    }
    if (operation.action === "delete_shift" || operation.action === "clear_day") {
      const rows = await tx
        .select({ id: shifts.id })
        .from(shifts)
        .where(
          and(
            eq(shifts.orgId, orgId),
            operation.action === "delete_shift" ? eq(shifts.id, operation.id) : eq(shifts.shiftDate, operation.date),
          ),
        );
      if (!rows.length) {
        if (operation.action === "delete_shift") throw new ShiftAdminOperationError("not_found", "Shift not found");
        return { deletedCount: 0 };
      }
      const locked = await lockShiftRows(
        tx,
        orgId,
        rows.map((row) => row.id),
      );
      const ids = locked
        .filter((row) => operation.action === "delete_shift" || row.shift_date === operation.date)
        .map((row) => row.id);
      if (!ids.length) {
        if (operation.action === "delete_shift") throw new ShiftAdminOperationError("not_found", "Shift not found");
        return { deletedCount: 0 };
      }
      await tx.delete(shiftSignups).where(and(eq(shiftSignups.orgId, orgId), inArray(shiftSignups.shiftId, ids)));
      await tx.delete(shifts).where(and(eq(shifts.orgId, orgId), inArray(shifts.id, ids)));
      return { deletedCount: ids.length };
    }
    if (operation.action === "copy_day") {
      // Serialize copies into the same target day so a retry or double-click cannot duplicate shifts.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${orgId}:shifts-copy:${operation.targetDate}`}))`);
      const rows = await tx
        .select()
        .from(shifts)
        .where(and(eq(shifts.orgId, orgId), eq(shifts.shiftDate, operation.sourceDate)));
      if (!rows.length) throw new ShiftAdminOperationError("validation", "No shifts found on source date");
      const existing = await tx
        .select({ shiftTypeId: shifts.shiftTypeId, startTime: shifts.startTime, endTime: shifts.endTime })
        .from(shifts)
        .where(and(eq(shifts.orgId, orgId), eq(shifts.shiftDate, operation.targetDate)));
      const slotKey = (row: { shiftTypeId: string; startTime: string | null; endTime: string | null }) =>
        `${row.shiftTypeId}|${row.startTime}|${row.endTime}`;
      const taken = new Set(existing.map(slotKey));
      const missing = rows.filter((row) => {
        const key = slotKey(row);
        if (taken.has(key)) return false;
        taken.add(key);
        return true;
      });
      if (!missing.length) return { copiedCount: 0, skippedCount: rows.length };
      await tx.insert(shifts).values(
        missing.map((row) => ({
          orgId,
          shiftTypeId: row.shiftTypeId,
          shiftDate: operation.targetDate,
          year: Number(operation.targetDate.slice(0, 4)),
          startTime: row.startTime,
          endTime: row.endTime,
          maxSlots: row.maxSlots,
          notes: row.notes,
          isPublished: operation.publish ?? false,
        })),
      );
      return { copiedCount: missing.length, skippedCount: rows.length - missing.length };
    }
    if (operation.action === "remove_signup") {
      if (!(await removeShiftSignupAsAdmin(operation.id, orgId, tx)))
        throw new ShiftAdminOperationError("not_found", "Shift signup not found");
      return { id: operation.id };
    }
    const signup = await tx.query.shiftSignups.findFirst({
      where: and(eq(shiftSignups.id, operation.id), eq(shiftSignups.orgId, orgId)),
    });
    if (!signup || !(await lockShiftRows(tx, orgId, [signup.shiftId])).length)
      throw new ShiftAdminOperationError("not_found", "Shift signup not found");
    const changed = await tx
      .update(shiftSignups)
      .set({ role: operation.role })
      .where(
        and(eq(shiftSignups.id, operation.id), eq(shiftSignups.orgId, orgId), eq(shiftSignups.shiftId, signup.shiftId)),
      )
      .returning({ id: shiftSignups.id });
    if (!changed.length) throw new ShiftAdminOperationError("not_found", "Shift signup not found");
    return { id: operation.id };
  });
}
