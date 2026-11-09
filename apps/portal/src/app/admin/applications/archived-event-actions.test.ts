import { beforeEach, describe, expect, it, vi } from "vitest";

// Side-effect import first: register vi.mock factories before ./actions loads.
import "./actions.test-harness";

import { dbAdmin } from "@playa-os/db/client";
import { canSendInterviewInvite } from "@playa-os/portal-data/contracts";
import { sendEmail } from "@playa-os/portal-data/email/client";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";

import { addInterviewNote, addRedFlag, assignInterviewer, sendInterviewInvite } from "./actions";
import {
  drizzleFindFirstQueue,
  drizzleSelectQueue,
  mockAssertEventWritable,
  mockLockApplicationProfilesForWrite,
  mockTransaction,
  resetDrizzleMock,
  txPassthrough,
} from "./actions.test-harness";

/** playa-0i3qp.11.2.33: an archived event's applications are read-only, admins included (ADR-132). */
const READ_ONLY = { error: EventReadOnlyError.MESSAGE, code: "EVENT_READ_ONLY" };

describe("admin application actions on an archived event", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("refuses an interviewer assignment and writes nothing", async () => {
    mockLockApplicationProfilesForWrite.mockRejectedValueOnce(new EventReadOnlyError());

    expect(await assignInterviewer("app-1", "interviewer-1")).toEqual(READ_ONLY);
    expect(dbAdmin.update).not.toHaveBeenCalled();
    expect(dbAdmin.insert).not.toHaveBeenCalled();
  });

  it("locks the new interviewer's profile and refuses one that is not in the org", async () => {
    mockLockApplicationProfilesForWrite.mockResolvedValueOnce({ eventId: null, userId: "user-1", profiles: new Set() });

    expect(await assignInterviewer("app-1", "ghost")).toEqual({ error: "Interviewer not found" });
    expect(mockLockApplicationProfilesForWrite).toHaveBeenCalledWith(expect.anything(), "org-1", "app-1", ["ghost"]);
    expect(dbAdmin.update).not.toHaveBeenCalled();
  });

  it("finds an interviewer sent as an uppercase uuid among the lowercase ids the lock returns", async () => {
    const id = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    mockLockApplicationProfilesForWrite.mockResolvedValueOnce({
      eventId: null,
      userId: "user-1",
      profiles: new Set([id]),
    });
    drizzleSelectQueue.push([{ assignedInterviewerId: null }]);

    expect(await assignInterviewer("app-1", id.toUpperCase())).toEqual({ success: true });
  });

  it.each([
    ["a red flag", () => addRedFlag("app-1", "flag")],
    ["an interview note", () => addInterviewNote("app-1", "note")],
  ])("refuses %s and writes nothing", async (_label, action) => {
    drizzleFindFirstQueue.push({ id: "admin-user", name: "Admin User" });
    mockAssertEventWritable.mockRejectedValueOnce(new EventReadOnlyError());

    expect(await action()).toEqual(READ_ONLY);
    expect(dbAdmin.update).not.toHaveBeenCalled();
    expect(dbAdmin.insert).not.toHaveBeenCalled();
  });

  it("refuses an interview invite before any write or email", async () => {
    drizzleSelectQueue.push([{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }]);
    mockLockApplicationProfilesForWrite.mockRejectedValueOnce(new EventReadOnlyError());

    expect(await sendInterviewInvite("app-1")).toEqual(READ_ONLY);
    expect(mockLockApplicationProfilesForWrite).toHaveBeenCalledWith(expect.anything(), "org-1", "app-1", [
      "user-1",
      "interviewer-1",
    ]);
    expect(dbAdmin.update).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("refuses an invite whose interviewer changed between the read and the lock", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }],
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-2" }],
    );

    expect(await sendInterviewInvite("app-1")).toEqual({
      error: "Application changed while the invite was being sent",
    });
    expect(dbAdmin.update).not.toHaveBeenCalled();
  });

  it("propagates an unexpected failure from the archived check", async () => {
    mockAssertEventWritable.mockRejectedValueOnce(new Error("connection lost"));

    await expect(addRedFlag("app-1", "flag")).rejects.toThrow("connection lost");
    expect(dbAdmin.update).not.toHaveBeenCalled();
  });

  it("refuses an invite whose applicant changed between the read and the lock", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }],
      [{ userId: "user-2", status: "pending", assignedInterviewerId: "interviewer-1" }],
    );

    expect(await sendInterviewInvite("app-1")).toEqual({
      error: "Application changed while the invite was being sent",
    });
  });

  it("refuses an invite when the application is gone under the lock", async () => {
    drizzleSelectQueue.push([{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }], []);

    expect(await sendInterviewInvite("app-1")).toEqual({ error: "Application not found" });
  });

  it("re-checks the status under the lock", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }],
      [{ userId: "user-1", status: "approved", assignedInterviewerId: "interviewer-1" }],
    );

    expect(await sendInterviewInvite("app-1")).toEqual({
      error: "Cannot send vibe check invite from status: approved. Application must be pending.",
    });
    expect(dbAdmin.update).not.toHaveBeenCalled();
  });

  it("falls back to a generic refusal when the status re-check gives no reason", async () => {
    vi.mocked(canSendInterviewInvite)
      .mockReturnValueOnce({ allowed: true })
      .mockReturnValueOnce({ allowed: false, reason: undefined } as ReturnType<typeof canSendInterviewInvite>);
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }],
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }],
    );

    expect(await sendInterviewInvite("app-1")).toEqual({ error: "Cannot send vibe check invite" });
  });
});
