import { invalidate } from "@/lib/cache";
import { ActionError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { createClient } from "@/lib/supabase/server";

/** A shift's year comes from its own date: data, never the clock (ADR-132). */
function dateYear(date: string): number {
  const year = Number(date.slice(0, 4));
  if (!Number.isInteger(year) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new ActionError(`Invalid shift date: ${date}`, "VALIDATION");
  }
  return year;
}

export type ShiftRole =
  | "lead"
  | "grill_master"
  | "batter_maker"
  | "fluffer"
  | "volunteer"
  | "water"
  | "pump_trucks"
  | "placement"
  | "power_hookup"
  | "burn_barrel"
  | "compost_recycling";
export async function createShiftType(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createClient();

      const name = formData.get("name") as string;
      const description = formData.get("description") as string;
      const durationHours = parseFloat(formData.get("duration_hours") as string);

      const { error } = await supabase.from("shift_types").insert({ name, description, duration_hours: durationHours });

      if (error) throw new ActionError(error.message, "DATABASE");

      invalidate.adminShifts();
    },
    { action: "createShiftType" },
  );
}

export async function updateShiftType(
  shiftTypeId: string,
  updates: { name?: string; description?: string; duration_hours?: number },
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createClient();
      const { error } = await supabase.from("shift_types").update(updates).eq("id", shiftTypeId);
      if (error) throw new ActionError(error.message, "DATABASE");
      invalidate.adminShifts();
    },
    { action: "updateShiftType" },
  );
}

export async function deleteShiftType(shiftTypeId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createClient();
      // Check if any shifts use this type
      const { count } = await supabase
        .from("shifts")
        .select("id", { count: "exact", head: true })
        .eq("shift_type_id", shiftTypeId);
      if (count && count > 0) {
        throw new ActionError(`Cannot delete: ${count} shift(s) use this type. Delete those shifts first.`, "CONFLICT");
      }
      const { error } = await supabase.from("shift_types").delete().eq("id", shiftTypeId);
      if (error) throw new ActionError(error.message, "DATABASE");
      invalidate.adminShifts();
    },
    { action: "deleteShiftType" },
  );
}

export async function createShift(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createClient();

      const shiftTypeId = formData.get("shift_type_id") as string;
      const shiftDate = formData.get("shift_date") as string;
      const startTime = formData.get("start_time") as string;
      const endTime = formData.get("end_time") as string;
      const maxSlots = parseInt(formData.get("max_slots") as string, 10);
      const notes = formData.get("notes") as string;
      const year = dateYear(shiftDate);

      const { error } = await supabase.from("shifts").insert({
        shift_type_id: shiftTypeId,
        shift_date: shiftDate,
        start_time: startTime,
        end_time: endTime,
        max_slots: maxSlots,
        notes,
        year,
      });

      if (error) throw new ActionError(error.message, "DATABASE");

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
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createClient();

      const shifts = dates.map((date) => ({
        shift_type_id: shiftTypeId,
        shift_date: date,
        start_time: startTime,
        end_time: endTime,
        max_slots: maxSlots,
        year: dateYear(date),
      }));

      const { error } = await supabase.from("shifts").insert(shifts);

      if (error) throw new ActionError(error.message, "DATABASE");

      invalidate.adminShifts();
    },
    { action: "bulkCreateShifts" },
  );
}

export async function deleteShift(shiftId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createClient();

      // First delete signups — abort if this fails to prevent orphaned data
      const { error: signupError } = await supabase.from("shift_signups").delete().eq("shift_id", shiftId);
      if (signupError) throw new ActionError(`Failed to delete signups: ${signupError.message}`, "DATABASE");

      const { error } = await supabase.from("shifts").delete().eq("id", shiftId);

      if (error) throw new ActionError(error.message, "DATABASE");

      invalidate.adminShifts();
    },
    { action: "deleteShift" },
  );
}

export async function updateShift(
  shiftId: string,
  updates: { max_slots?: number; notes?: string; start_time?: string; end_time?: string },
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createClient();

      const { error } = await supabase.from("shifts").update(updates).eq("id", shiftId);

      if (error) throw new ActionError(error.message, "DATABASE");

      invalidate.adminShifts();
    },
    { action: "updateShift" },
  );
}

export async function removeShiftSignup(signupId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createClient();

      const { error } = await supabase.from("shift_signups").delete().eq("id", signupId);

      if (error) throw new ActionError(error.message, "DATABASE");

      invalidate.adminShifts();
    },
    { action: "removeShiftSignup" },
  );
}

export async function updateSignupRole(signupId: string, role: ShiftRole): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createClient();

      const { error } = await supabase.from("shift_signups").update({ role }).eq("id", signupId);

      if (error) throw new ActionError(error.message, "DATABASE");

      invalidate.adminShifts();
    },
    { action: "updateSignupRole" },
  );
}

export async function clearShiftsForDate(date: string): Promise<Result<{ deletedCount: number }>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createClient();
      const year = dateYear(date);

      // Get all shifts on this date
      const { data: shifts, error: fetchError } = await supabase
        .from("shifts")
        .select("id")
        .eq("shift_date", date)
        .eq("year", year);

      if (fetchError) throw new ActionError(fetchError.message, "DATABASE");

      if (!shifts || shifts.length === 0) {
        return { deletedCount: 0 };
      }

      // Delete each shift (deleteShift handles signups internally)
      let deletedCount = 0;
      for (const shift of shifts) {
        const result = await deleteShift(shift.id);
        if (result.success) {
          deletedCount++;
        }
      }

      return { deletedCount };
    },
    { action: "clearShiftsForDate" },
  );
}

export async function copyShiftDay(sourceDate: string, targetDate: string): Promise<Result<{ copiedCount: number }>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createClient();

      // Get all shifts from source date
      const { data: sourceShifts, error: fetchError } = await supabase
        .from("shifts")
        .select("shift_type_id, start_time, end_time, max_slots, notes")
        .eq("shift_date", sourceDate)
        .eq("year", dateYear(sourceDate));

      if (fetchError) throw new ActionError(fetchError.message, "DATABASE");

      if (!sourceShifts || sourceShifts.length === 0) {
        throw new ActionError("No shifts found on source date", "VALIDATION");
      }

      // Create copies on target date
      const newShifts = sourceShifts.map((s) => ({
        shift_type_id: s.shift_type_id,
        shift_date: targetDate,
        start_time: s.start_time,
        end_time: s.end_time,
        max_slots: s.max_slots,
        notes: s.notes,
        year: dateYear(targetDate),
      }));

      const { error: insertError } = await supabase.from("shifts").insert(newShifts);

      if (insertError) throw new ActionError(insertError.message, "DATABASE");

      invalidate.adminShifts();
      return { copiedCount: newShifts.length };
    },
    { action: "copyShiftDay" },
  );
}
