import { APPLICATION_AUDIT_ACTIONS } from "@playa-os/portal-data/contracts/application-audit-actions";
import { describe, expect, it } from "vitest";

import { ADMIN_APPLICATION_ACTIONS, AUDIT_ACTION_FOR } from "./audit-action";

describe("admin application request → audit action", () => {
  it("maps every request action to an action the audit CHECK allows", () => {
    for (const action of ADMIN_APPLICATION_ACTIONS) {
      expect(APPLICATION_AUDIT_ACTIONS).toContain(AUDIT_ACTION_FOR[action]);
    }
  });

  it("never records a request verb as the audit action", () => {
    for (const action of ADMIN_APPLICATION_ACTIONS) {
      expect(APPLICATION_AUDIT_ACTIONS).not.toContain(action);
    }
  });

  it("pins the mapping", () => {
    expect(AUDIT_ACTION_FOR).toEqual({
      approve: "approved",
      reject: "rejected",
      waitlist: "waitlisted",
      send_interview_invite: "interview_invite_sent",
      mark_interviewed: "interview_completed",
      add_note: "note_added",
    });
  });
});
