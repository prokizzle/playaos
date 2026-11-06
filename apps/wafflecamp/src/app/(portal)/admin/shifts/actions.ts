"use server";

import { invalidate } from "@/lib/cache";
import { ActionError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";
import { ambiguousShiftYearMessage, isAmbiguousShiftYear } from "@/lib/playaos/domains/shift-event-scope";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

const INVALID_SHIFT_YEAR = "Invalid shift year";

/** The admin page's year arrives from the client as a bound argument, so it is checked before scoping on it. */
const isShiftYear = (year: unknown): year is number =>
  Number.isInteger(year) && Number(year) >= 1000 && Number(year) <= 9999;

export async function createShiftType(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      await domains.shifts.adminOperation({
        action: "create_type",
        name: String(formData.get("name") ?? ""),
        description: String(formData.get("description") ?? ""),
        durationHours: Number(formData.get("duration_hours")),
      });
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
      const domains = await requirePlayaosAdmin();
      await domains.shifts.adminOperation({
        action: "update_type",
        id: shiftTypeId,
        name: updates.name,
        description: updates.description,
        durationHours: updates.duration_hours,
      });
      invalidate.adminShifts();
    },
    { action: "updateShiftType" },
  );
}

export async function deleteShiftType(shiftTypeId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      await domains.shifts.adminOperation({ action: "delete_type", id: shiftTypeId });
      invalidate.adminShifts();
    },
    { action: "deleteShiftType" },
  );
}

export async function createShift(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      await domains.shifts.adminOperation({
        action: "create_shift",
        shiftTypeId: String(formData.get("shift_type_id") ?? ""),
        shiftDate: String(formData.get("shift_date") ?? ""),
        startTime: String(formData.get("start_time") ?? ""),
        endTime: String(formData.get("end_time") ?? ""),
        maxSlots: Number(formData.get("max_slots")),
        notes: String(formData.get("notes") ?? ""),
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
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      await domains.shifts.adminOperation({ action: "bulk_create", shiftTypeId, dates, startTime, endTime, maxSlots });
      invalidate.adminShifts();
    },
    { action: "bulkCreateShifts" },
  );
}

export async function deleteShift(shiftId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      await domains.shifts.adminOperation({ action: "delete_shift", id: shiftId });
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
      const domains = await requirePlayaosAdmin();
      await domains.shifts.adminOperation({
        action: "update_shift",
        id: shiftId,
        maxSlots: updates.max_slots,
        notes: updates.notes,
        startTime: updates.start_time,
        endTime: updates.end_time,
      });
      invalidate.adminShifts();
    },
    { action: "updateShift" },
  );
}

export async function assignUserToShift(
  shiftId: string,
  userId: string,
  options?: { forceAssign?: boolean },
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      await domains.shifts.adminWorkflow({
        action: "assign_member",
        shiftId,
        memberId: userId,
        forceAssign: options?.forceAssign,
      });
      invalidate.adminShifts();
    },
    { action: "assignUserToShift" },
  );
}

// Alias for backward compatibility
export const assignMemberToShift = assignUserToShift;

/**
 * Returns a list of members available for a specific shift date.
 * Filters out members who won't be on playa that day.
 * Includes dietary_restrictions for dietary filter per NotebookLM.
 * Includes shift_capabilities for role capability filter per NotebookLM.
 */
export async function getAvailableMembersForShift(shiftDate: string) {
  const domains = await requirePlayaosAdmin();
  return domains.shifts.getAvailableMembersForShift(shiftDate);
}

export interface ShelterForShift {
  id: string;
  name: string;
  shelter_type: string;
  members: Array<{
    id: string;
    name: string;
    available: boolean;
    reason?: string;
  }>;
  allAvailable: boolean;
  availableCount: number;
}

/**
 * Returns shelters with their occupants and per-member availability for a shift date.
 * Used by the "By Shelter" tab in the assign modal.
 */
export async function getAvailableSheltersForShift(shiftDate: string) {
  const domains = await requirePlayaosAdmin();
  return domains.shifts.getAvailableSheltersForShift(shiftDate);
}

/**
 * Assigns all occupants of a shelter to a shift.
 * Validates group availability unless forceAssign is true.
 */
export async function assignShelterToShift(
  shiftId: string,
  shelterId: string,
  options?: { forceAssign?: boolean },
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      await domains.shifts.adminWorkflow({
        action: "assign_shelter",
        shiftId,
        shelterId,
        forceAssign: options?.forceAssign,
      });
      invalidate.adminShifts();
    },
    { action: "assignShelterToShift" },
  );
}

/**
 * Returns members who don't have any shift assignments for the current year.
 * Per NotebookLM: Unassigned Member Sidebar
 */
export async function getUnassignedMembers() {
  const domains = await requirePlayaosAdmin();
  return domains.shifts.getUnassignedMembers();
}

/**
 * Returns members who share the same shelter with anyone already signed up for a shift.
 * Encourages shelter-mates to work together on shifts.
 */
export async function getShelterMatesForShift(shiftId: string) {
  const domains = await requirePlayaosAdmin();
  return domains.shifts.getShelterMatesForShift(shiftId);
}

export async function removeShiftSignup(signupId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      await domains.shifts.adminOperation({ action: "remove_signup", id: signupId });
      invalidate.adminShifts();
    },
    { action: "removeShiftSignup" },
  );
}

// Waffle roles + camp infrastructure roles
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

export async function updateSignupRole(signupId: string, role: ShiftRole): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      await domains.shifts.adminOperation({ action: "signup_role", id: signupId, role });
      invalidate.adminShifts();
    },
    { action: "updateSignupRole" },
  );
}

/**
 * Clear all shifts for a specific date.
 * Per NotebookLM: Bulk Edit - clear day
 */
export async function clearShiftsForDate(date: string): Promise<Result<{ deletedCount: number }>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      const result = await domains.shifts.adminOperation({ action: "clear_day", date });
      invalidate.adminShifts();
      return { deletedCount: result.deletedCount ?? 0 };
    },
    { action: "clearShiftsForDate" },
  );
}

/**
 * Copy all shifts from one date to another.
 * Per NotebookLM: Bulk Edit - copy day structure
 */
export async function copyShiftDay(sourceDate: string, targetDate: string): Promise<Result<{ copiedCount: number }>> {
  return withErrorHandling(
    async () => {
      const domains = await requirePlayaosAdmin();
      const result = await domains.shifts.adminOperation({ action: "copy_day", sourceDate, targetDate });
      invalidate.adminShifts();
      return { copiedCount: result.copiedCount ?? 0 };
    },
    { action: "copyShiftDay" },
  );
}

/**
 * Publish shift assignments by sending email notifications to all members with confirmed signups.
 * Per NotebookLM: Publish/Notify button
 *
 * `year` is the year the admin page lists, so publish acts on the same event the page shows (ADR-132).
 */
export async function publishShiftAssignments(year: number): Promise<
  Result<{
    notificationsSent: number;
    notificationsFailed: number;
    totalMembers: number;
  }>
> {
  return withErrorHandling(
    async () => {
      if (!isShiftYear(year)) throw new ActionError(INVALID_SHIFT_YEAR, "VALIDATION");
      const domains = await requirePlayaosAdmin();
      const result = await domains.shifts.adminWorkflow({ action: "publish", year }).catch((error: unknown) => {
        // A year with several events cannot be published by year alone (409 EVENT_REQUIRED).
        if (isAmbiguousShiftYear(error)) throw new ActionError(ambiguousShiftYearMessage(year), "CONFLICT");
        throw error;
      });
      invalidate.adminShifts();
      return {
        notificationsSent: result.notificationsSent ?? 0,
        notificationsFailed: result.notificationsFailed ?? 0,
        totalMembers: result.totalMembers ?? 0,
      };
    },
    { action: "publishShiftAssignments" },
  );
}

// Types for the roster view
export interface RosterMember {
  id: string;
  name: string;
  arrival_date: string | null;
  departure_date: string | null;
  quota: {
    waffleComplete: boolean;
    dinnerComplete: boolean;
    status: "complete" | "incomplete" | "none";
    waffleCount: number;
    dinnerCount: number;
  };
}

export interface RosterShelter {
  shelterId: string | null;
  shelterName: string | null;
  members: RosterMember[];
}

/**
 * Fetches all active members grouped by shelter with shift quota status.
 * Used by the Roster tab for batch shift assignment. `year` is the year the admin page lists (ADR-132).
 */
export async function fetchRosterWithQuotas(year: number): Promise<{ roster?: RosterShelter[]; error?: string }> {
  if (!isShiftYear(year)) return { error: INVALID_SHIFT_YEAR };
  const domains = await requirePlayaosAdmin();
  try {
    return await domains.shifts.fetchRosterWithQuotas(year);
  } catch (error) {
    if (isAmbiguousShiftYear(error)) return { error: ambiguousShiftYearMessage(year) };
    throw error;
  }
}
