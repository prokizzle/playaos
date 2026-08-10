import { beforeEach, describe, expect, it, vi } from "vitest";

// Side-effect import first: register vi.mock factories before ./actions loads.
import "./actions.test-harness";

import { dbAdmin } from "@playa-os/db/client";
import { sendEmail } from "@playa-os/portal-data/email/client";
import { sendPush } from "@playa-os/portal-data/notifications/push";

import { addInterviewNote, addRedFlag, assignInterviewer } from "./actions";
import { drizzleFindFirstQueue, resetDrizzleMock } from "./actions.test-harness";

describe("addRedFlag", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("returns error if application not found", async () => {
    drizzleFindFirstQueue.push(null);

    const result = await addRedFlag("app-1", "Concerning behavior");

    expect(result).toEqual({ error: "Application not found" });
  });

  it("adds red flag to existing flags", async () => {
    drizzleFindFirstQueue.push({ interviewRedFlags: [{ flag: "Previous flag" }] });

    const result = await addRedFlag("app-1", "New flag");

    expect(result).toEqual({ success: true });
  });

  it("creates flags array if none exist", async () => {
    drizzleFindFirstQueue.push({ interviewRedFlags: null });

    const result = await addRedFlag("app-1", "First flag");

    expect(result).toEqual({ success: true });
  });
});

describe("addInterviewNote", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("adds note to existing notes", async () => {
    drizzleFindFirstQueue.push(
      { id: "admin-user", name: "Admin User" }, // actor profile
      { interviewerNotes: [{ note: "Previous" }] }, // application
    );

    const result = await addInterviewNote("app-1", "New note");

    expect(result).toEqual({ success: true });
  });

  it("creates notes array if none exist", async () => {
    drizzleFindFirstQueue.push(
      { id: "admin-user", name: "Admin User" }, // actor profile
      { interviewerNotes: null }, // application
    );

    const result = await addInterviewNote("app-1", "First note");

    expect(result).toEqual({ success: true });
  });

  it("returns error if application not found", async () => {
    drizzleFindFirstQueue.push(
      { id: "admin-user", name: "Admin User" }, // actor profile
      null, // application not found
    );

    const result = await addInterviewNote("app-1", "note");

    expect(result).toEqual({ error: "Application not found" });
  });
});

describe("addInterviewNote - additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("uses 'Unknown' when actor profile is not found", async () => {
    drizzleFindFirstQueue.push(
      null, // actor profile not found
      { interviewerNotes: [] }, // application
    );

    const result = await addInterviewNote("app-1", "A note");

    expect(result).toEqual({ success: true });
  });

  it("uses 'Unknown' when actor profile has no name", async () => {
    drizzleFindFirstQueue.push(
      { id: "admin-user", name: null }, // actor profile with null name
      { interviewerNotes: [] }, // application
    );

    const result = await addInterviewNote("app-1", "A note");

    expect(result).toEqual({ success: true });
  });
});

describe("assignInterviewer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("assigns interviewer and creates audit log", async () => {
    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ success: true });
  });

  it("handles null interviewer (unassign)", async () => {
    const result = await assignInterviewer("app-1", null);

    expect(result).toEqual({ success: true });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends push notification to assigned interviewer when userId is found", async () => {
    // assignInterviewer calls dbAdmin.query.interviewers.findFirst -> dbAdmin.query.applications.findFirst -> dbAdmin.query.profiles.findFirst
    drizzleFindFirstQueue.push(
      { userId: "interviewer-user-1" }, // interviewer
      { userId: "user-1" }, // application
      { name: "Applicant Name" }, // applicant profile
    );

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ success: true });
    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["interviewer-user-1"],
        category: "interviewer_assigned",
      }),
    );
  });

  it("does not send push if interviewer has no userId", async () => {
    drizzleFindFirstQueue.push({ userId: null }); // interviewer with no userId

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ success: true });
    expect(sendPush).not.toHaveBeenCalled();
  });
});

describe("assignInterviewer - additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("returns error when db operation throws", async () => {
    vi.mocked(dbAdmin.update).mockImplementationOnce(() => {
      throw new Error("DB connection failed");
    });

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ error: "DB connection failed" });
  });

  it("returns 'Unknown error' when non-Error is thrown in catch", async () => {
    vi.mocked(dbAdmin.update).mockImplementationOnce(() => {
      throw "string error";
    });

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ error: "Unknown error" });
  });

  it("uses 'an applicant' when application has no userId", async () => {
    drizzleFindFirstQueue.push(
      { userId: "interviewer-user-1" }, // interviewer
      { userId: null }, // application with no userId
    );

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ success: true });
    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        body: "You've been assigned to conduct a vibe check with an applicant",
      }),
    );
  });

  it("uses 'an applicant' when applicant profile has no name", async () => {
    drizzleFindFirstQueue.push(
      { userId: "interviewer-user-1" }, // interviewer
      { userId: "user-1" }, // application
      { name: null }, // profile with no name
    );

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ success: true });
    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        body: "You've been assigned to conduct a vibe check with an applicant",
      }),
    );
  });

  it("uses 'an applicant' when applicant profile has empty string name", async () => {
    drizzleFindFirstQueue.push(
      { userId: "interviewer-user-1" }, // interviewer
      { userId: "user-1" }, // application
      { name: "" }, // profile with empty name
    );

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ success: true });
    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        body: "You've been assigned to conduct a vibe check with an applicant",
      }),
    );
  });

  it("does not look up application when interviewer is not found", async () => {
    drizzleFindFirstQueue.push(null); // interviewer not found

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ success: true });
    expect(sendPush).not.toHaveBeenCalled();
  });
});
