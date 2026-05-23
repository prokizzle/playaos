// Re-export all shift server actions and types from their focused modules.
// Each source file carries its own "use server" directive — this barrel is
// purely a forwarding layer for imports.
//
// Note: this file MUST NOT carry "use server" because Next.js requires that
// only async function declarations be exported from a "use server" module.
// Named re-exports (`export { foo } from "..."`) are not async function
// declarations and trigger turbopack to fail with
// "Only async functions are allowed to be exported in a 'use server' file".

export type { ShiftRole } from "./shift-assignment-actions";
export {
  assignMemberToShift,
  assignShelterToShift,
  assignUserToShift,
  removeShiftSignup,
  updateSignupRole,
} from "./shift-assignment-actions";
export { clearShiftsForDate, copyShiftDay, publishShiftAssignments } from "./shift-batch-actions";
export { bulkCreateShifts, createShift, deleteShift, updateShift } from "./shift-crud-actions";
export type { RosterMember, RosterShelter, ShelterForShift } from "./shift-query-actions";
export {
  fetchRosterWithQuotas,
  getAvailableMembersForShift,
  getAvailableSheltersForShift,
  getShelterMatesForShift,
  getUnassignedMembers,
} from "./shift-query-actions";
export { createShiftType, deleteShiftType, updateShiftType } from "./shift-type-actions";
