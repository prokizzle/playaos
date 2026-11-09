import { beforeEach, describe, expect, it, vi } from "vitest";

// Side-effect import first: register vi.mock factories before ./actions loads.
import "./actions.test-harness";

import { dbAdmin } from "@playa-os/db/client";
import { sendEmail } from "@playa-os/portal-data/email/client";
import { sendPush } from "@playa-os/portal-data/notifications/push";

import { addInterviewNote, addRedFlag, assignInterviewer } from "./actions";
import {
  drizzleFindFirstQueue,
  drizzleSelectQueue,
  mockLockApplicationForEventWrite,
  resetDrizzleMock,
} from "./actions.test-harness";

/**
 * Walks a Drizzle `SQL` condition's queryChunks for a referenced column name.
 * PLA-479: assignInterviewer/sendInterviewInvite both pass a profiles.id, so
 * the interviewer lookup must filter on interviewers.userId ("user_id") — not
 * interviewers.id ("id"), which would silently never match.
 */
function sqlReferencesColumn(node: unknown, columnName: string): boolean {
  if (node == null || typeof node !== "object") return false;
  const withName = node as { name?: unknown };
  if (typeof withName.name === "string" && withName.name === columnName) return true;
  const withChunks = node as { queryChunks?: unknown };
  if (Array.isArray(withChunks.queryChunks)) {
    return withChunks.queryChunks.some((chunk) => sqlReferencesColumn(chunk, columnName));
  }
  return false;
}

describe("addRedFlag", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("returns error if application not found", async () => {
    mockLockApplicationForEventWrite.mockResolvedValueOnce(null);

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
    drizzleFindFirstQueue.push({ id: "admin-user", name: "Admin User" }); // actor profile
    mockLockApplicationForEventWrite.mockResolvedValueOnce(null);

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
    drizzleSelectQueue.push([{ assignedInterviewerId: null }]);

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ success: true });
  });

  it("handles null interviewer (unassign)", async () => {
    drizzleSelectQueue.push([{ assignedInterviewerId: "interviewer-1" }]);

    const result = await assignInterviewer("app-1", null);

    expect(result).toEqual({ success: true });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends push notification to assigned interviewer when userId is found", async () => {
    drizzleSelectQueue.push([{ assignedInterviewerId: null }]);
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
    drizzleSelectQueue.push([{ assignedInterviewerId: null }]);
    drizzleFindFirstQueue.push({ userId: null }); // interviewer with no userId

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ success: true });
    expect(sendPush).not.toHaveBeenCalled();
  });

  it("looks up the interviewer by interviewers.userId, not interviewers.id (PLA-479)", async () => {
    drizzleSelectQueue.push([{ assignedInterviewerId: null }]);
    drizzleFindFirstQueue.push({ userId: "interviewer-user-1" });

    await assignInterviewer("app-1", "profile-id-of-admin");

    const call = vi.mocked(dbAdmin.query.interviewers.findFirst).mock.calls[0]?.[0] as { where?: unknown };
    expect(sqlReferencesColumn(call?.where, "user_id")).toBe(true);
    expect(sqlReferencesColumn(call?.where, "id")).toBe(false);
  });

  it("records the previous and new interviewer in the audit log (PLA-93)", async () => {
    // 1st select: previous application row. 2nd select: name lookup for both ids.
    drizzleSelectQueue.push(
      [{ assignedInterviewerId: "old-profile-id" }],
      [
        { id: "old-profile-id", name: "Old Interviewer" },
        { id: "new-profile-id", name: "New Interviewer" },
      ],
    );

    await assignInterviewer("app-1", "new-profile-id");

    const insertChain = vi.mocked(dbAdmin.insert).mock.results[0]?.value as { values: ReturnType<typeof vi.fn> };
    const values = insertChain.values.mock.calls[0]?.[0];
    expect(values).toMatchObject({
      action: "interviewer_assigned",
      details: {
        interviewer_id: "new-profile-id",
        interviewer_name: "New Interviewer",
        previous_interviewer_id: "old-profile-id",
        previous_interviewer_name: "Old Interviewer",
      },
    });
  });

  it("records a null previous interviewer when there was none (first assignment)", async () => {
    drizzleSelectQueue.push([{ assignedInterviewerId: null }], [{ id: "new-profile-id", name: "New Interviewer" }]);

    await assignInterviewer("app-1", "new-profile-id");

    const insertChain = vi.mocked(dbAdmin.insert).mock.results[0]?.value as { values: ReturnType<typeof vi.fn> };
    const values = insertChain.values.mock.calls[0]?.[0];
    expect(values).toMatchObject({
      details: {
        interviewer_id: "new-profile-id",
        interviewer_name: "New Interviewer",
        previous_interviewer_id: null,
        previous_interviewer_name: null,
      },
    });
  });

  it("returns an error and skips the update/audit log when the application does not exist (Sentry finding, PR #1830)", async () => {
    drizzleSelectQueue.push([]);

    const result = await assignInterviewer("nonexistent-app", "new-profile-id");

    expect(result).toEqual({ error: "Application not found" });
    expect(dbAdmin.update).not.toHaveBeenCalled();
    expect(dbAdmin.insert).not.toHaveBeenCalled();
  });

  it("skips the audit log entry when re-assigning the same interviewer (Sentry finding, PR #1830)", async () => {
    drizzleSelectQueue.push([{ assignedInterviewerId: "interviewer-1" }]);

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ success: true });
    expect(dbAdmin.insert).not.toHaveBeenCalled();
  });
});

describe("assignInterviewer - additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("returns error when db operation throws", async () => {
    drizzleSelectQueue.push([{ assignedInterviewerId: null }]);
    vi.mocked(dbAdmin.update).mockImplementationOnce(() => {
      throw new Error("DB connection failed");
    });

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ error: "DB connection failed" });
  });

  it("returns 'Unknown error' when non-Error is thrown in catch", async () => {
    drizzleSelectQueue.push([{ assignedInterviewerId: null }]);
    vi.mocked(dbAdmin.update).mockImplementationOnce(() => {
      throw "string error";
    });

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ error: "Unknown error" });
  });

  it("uses 'an applicant' when application has no userId", async () => {
    drizzleSelectQueue.push([{ assignedInterviewerId: null }]);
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
    drizzleSelectQueue.push([{ assignedInterviewerId: null }]);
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
    drizzleSelectQueue.push([{ assignedInterviewerId: null }]);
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
    drizzleSelectQueue.push([{ assignedInterviewerId: null }]);
    drizzleFindFirstQueue.push(null); // interviewer not found

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ success: true });
    expect(sendPush).not.toHaveBeenCalled();
  });
});
