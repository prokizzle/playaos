import type { ShiftAdminOperation, ShiftAdminOperationResult } from "@playaos/api-client";

import { ActionError } from "@/lib/errors/errors";
import type { Result } from "@/lib/errors/result";

import * as legacy from "./shifts-legacy-writes";

function unwrap<T>(result: Result<T>): T {
  if (!result.success) throw new ActionError(result.error, result.code);
  return result.data;
}
function form(values: Record<string, string | number | undefined>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) if (value !== undefined) data.set(key, String(value));
  return data;
}
export async function runLegacyShiftOperation(input: ShiftAdminOperation): Promise<ShiftAdminOperationResult> {
  switch (input.action) {
    case "create_type":
      unwrap(
        await legacy.createShiftType(
          form({ name: input.name, description: input.description, duration_hours: input.durationHours }),
        ),
      );
      break;
    case "update_type":
      unwrap(
        await legacy.updateShiftType(input.id, {
          name: input.name,
          description: input.description,
          duration_hours: input.durationHours,
        }),
      );
      break;
    case "delete_type":
      unwrap(await legacy.deleteShiftType(input.id));
      break;
    case "create_shift":
      unwrap(
        await legacy.createShift(
          form({
            shift_type_id: input.shiftTypeId,
            shift_date: input.shiftDate,
            start_time: input.startTime,
            end_time: input.endTime,
            max_slots: input.maxSlots,
            notes: input.notes,
          }),
        ),
      );
      break;
    case "update_shift":
      unwrap(
        await legacy.updateShift(input.id, {
          max_slots: input.maxSlots,
          notes: input.notes,
          start_time: input.startTime,
          end_time: input.endTime,
        }),
      );
      break;
    case "delete_shift":
      unwrap(await legacy.deleteShift(input.id));
      break;
    case "bulk_create":
      unwrap(
        await legacy.bulkCreateShifts(input.shiftTypeId, input.dates, input.startTime, input.endTime, input.maxSlots),
      );
      break;
    case "clear_day":
      return unwrap(await legacy.clearShiftsForDate(input.date));
    case "copy_day":
      return unwrap(await legacy.copyShiftDay(input.sourceDate, input.targetDate));
    case "remove_signup":
      unwrap(await legacy.removeShiftSignup(input.id));
      break;
    case "signup_role":
      unwrap(await legacy.updateSignupRole(input.id, input.role as legacy.ShiftRole));
      break;
  }
  return {};
}

export async function runLegacyShiftWorkflow(
  input: import("@playaos/api-client").ShiftAdminWorkflow,
): Promise<import("@playaos/api-client").ShiftAdminWorkflowResult> {
  const workflow = await import("./shifts-legacy-workflow");
  if (input.action === "publish") {
    // The legacy backend has no event scope: publish exactly the bound year, never the clock (ADR-132).
    if (typeof input.year !== "number") throw new ActionError("Publishing needs the camp year", "VALIDATION");
    return unwrap(await workflow.publishShiftAssignments(input.year));
  }
  if (input.action === "assign_member")
    unwrap(await workflow.assignUserToShift(input.shiftId, input.memberId, { forceAssign: input.forceAssign }));
  else unwrap(await workflow.assignShelterToShift(input.shiftId, input.shelterId, { forceAssign: input.forceAssign }));
  return {};
}
