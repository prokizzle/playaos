import { describe, expect, it } from "vitest";

import { profilesRouter } from "../profiles";
import { profileSelfProcedures } from "../profiles-self";

// Guards the PLA-916 split: the profiles router must expose exactly the same set
// of procedures after the member self-service procedures were extracted into
// ./profiles-self. A dropped, renamed, or duplicated procedure changes the public
// tRPC API and fails here.
const EXPECTED_PROCEDURES = [
  "delete",
  "getById",
  "getEditHistory",
  "getReferrer",
  "getSelf",
  "invite",
  "list",
  "search",
  "updateAdminNotificationPreferences",
  "updateAdminRoles",
  "updateCommunicationPreferences",
  "updateFull",
  "updatePartial",
  "updateRole",
  "updateSelf",
  "updateStatus",
  "uploadPhoto",
].sort();

function procedureNames(): string[] {
  const def = (profilesRouter as unknown as { _def: { procedures: Record<string, unknown> } })._def;
  return Object.keys(def.procedures).sort();
}

describe("profilesRouter composition (PLA-916)", () => {
  it("exposes exactly the expected procedures after the self-service split", () => {
    expect(procedureNames()).toEqual(EXPECTED_PROCEDURES);
  });

  it("sources the member self-service procedures from ./profiles-self", () => {
    const selfKeys = Object.keys(profileSelfProcedures).sort();
    expect(selfKeys).toEqual([
      "getReferrer",
      "getSelf",
      "search",
      "updateAdminNotificationPreferences",
      "updateCommunicationPreferences",
      "updateSelf",
      "uploadPhoto",
    ]);
    for (const key of selfKeys) {
      expect(procedureNames()).toContain(key);
    }
  });
});
