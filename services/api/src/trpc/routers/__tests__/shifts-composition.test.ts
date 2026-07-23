import { describe, expect, it } from "vitest";

import { shiftAvailabilityProcedures } from "../shift-availability";
import { shiftsRouter } from "../shifts";

// Guards the PLA-916 split: the shifts router must expose exactly the same set of
// procedures after the availability/roster queries were extracted into
// ./shift-availability. A dropped, renamed, or duplicated procedure changes the
// public tRPC API and fails here.
const EXPECTED_PROCEDURES = [
  "assignShelterToShift",
  "assignUserToShift",
  "bulkCreateShifts",
  "clearShiftsForDate",
  "copyShiftDay",
  "createShift",
  "createShiftType",
  "deleteShift",
  "deleteShiftType",
  "fetchRosterWithQuotas",
  "getAvailableMembersForShift",
  "getAvailableSheltersForShift",
  "getShelterMatesForShift",
  "getUnassignedMembers",
  "publishShiftAssignments",
  "removeShiftSignup",
  "updateShift",
  "updateShiftType",
  "updateSignupRole",
].sort();

function procedureNames(): string[] {
  const def = (shiftsRouter as unknown as { _def: { procedures: Record<string, unknown> } })._def;
  return Object.keys(def.procedures).sort();
}

describe("shiftsRouter composition (PLA-916)", () => {
  it("exposes exactly the expected procedures after the availability split", () => {
    expect(procedureNames()).toEqual(EXPECTED_PROCEDURES);
  });

  it("sources the availability/roster queries from ./shift-availability", () => {
    const availabilityKeys = Object.keys(shiftAvailabilityProcedures).sort();
    expect(availabilityKeys).toEqual([
      "fetchRosterWithQuotas",
      "getAvailableMembersForShift",
      "getAvailableSheltersForShift",
      "getShelterMatesForShift",
      "getUnassignedMembers",
    ]);
    for (const key of availabilityKeys) {
      expect(procedureNames()).toContain(key);
    }
  });
});
