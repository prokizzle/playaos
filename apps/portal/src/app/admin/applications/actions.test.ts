import { beforeEach, describe, expect, it, vi } from "vitest";

// Typed helpers for mocking db.transaction — avoids biome noExplicitAny lint errors
// biome-ignore lint/suspicious/noExplicitAny: Drizzle transaction type is complex; mock needs type bypass
const mockTransaction = () => vi.mocked(db.transaction as any);
// biome-ignore lint/suspicious/noExplicitAny: callback signature varies per test
const txPassthrough = async (fn: any) => fn(db);

// Mock next/cache (sanity/email-content uses unstable_cache)
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: <T>(fn: () => T) => fn,
}));

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  addBreadcrumb: vi.fn(),
  captureMessage: vi.fn(),
}));

// Mock email sending
vi.mock("@playa-os/portal-data/email/client", () => ({
  sendEmail: vi.fn(() => Promise.resolve()),
}));

// Mock email templates
vi.mock("@playa-os/portal-data/email/templates/application-status", () => ({
  ApplicationStatusEmail: vi.fn(() => "mocked-email"),
}));

// Mock Brevo analytics (approveApplication calls sendBrevoEvent)
vi.mock("@playa-os/portal-data/analytics/destinations/brevo", () => ({
  sendBrevoEvent: vi.fn(),
}));

// Mock campaigns integration check — default to false (no integration configured)
vi.mock("@playa-os/portal-data/email/providers/campaigns", () => ({
  hasCampaignsIntegration: vi.fn().mockResolvedValue(false),
}));

// Mock Sanity email content (source imports getEmailSendProps)
vi.mock("@playa-os/portal-data/email/email-content", () => ({
  getEmailSendProps: vi.fn((_templateId: string, _vars: Record<string, string>, options: { defaultSubject: string }) =>
    Promise.resolve({
      subject: options.defaultSubject,
      baseContent: null,
      templateContent: null,
    }),
  ),
  fetchEmailBaseContent: vi.fn(() => Promise.resolve(null)),
  interpolateVariables: vi.fn((_template: string, _vars: Record<string, string>) => ""),
}));

// Mock cache invalidation
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    adminApplications: vi.fn(),
    adminApplicationDetail: vi.fn(),
    adminProfiles: vi.fn(),
  },
}));

// Mock push notifications
vi.mock("@playa-os/portal-data/notifications/push", () => ({
  sendPush: vi.fn().mockResolvedValue(undefined),
  pushNoop: vi.fn(),
}));

// Mock analytics
vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: {
    INTERVIEW_INVITE_SENT: "Interview Invite Sent",
    APPLICATION_APPROVED: "Application Approved",
    APPLICATION_REJECTED: "Application Rejected",
    APPLICATION_WAITLISTED: "Application Waitlisted",
    INTERVIEW_COMPLETED: "Interview Completed",
    INTERVIEWER_ASSIGNED: "Interviewer Assigned",
    RED_FLAG_ADDED: "Red Flag Added",
    INTERVIEW_NOTE_ADDED: "Interview Note Added",
  },
  track: vi.fn(),
}));

// Mock logger
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

// Mock plan limits
vi.mock("@playa-os/portal-data/gates/plan-limits", () => ({
  runWithCapGate: vi.fn(),
}));

// Mock contracts
vi.mock("@playa-os/portal-data/contracts", () => ({
  assertApplicationProfileSync: vi.fn(),
  assertValidProfileTransition: vi.fn(),
  assertValidTransition: vi.fn(),
  canApprove: vi.fn((status: string, agreesToPrinciples: boolean) => {
    if (!agreesToPrinciples) {
      return { allowed: false, reason: "Applicant has not agreed to camp principles" };
    }
    if (["approved", "rejected", "waitlisted"].includes(status)) {
      return { allowed: false, reason: `Application already has terminal status: ${status}` };
    }
    return { allowed: true };
  }),
  canMarkInterviewComplete: vi.fn((status: string) => {
    if (!["invite_sent", "interview_scheduled"].includes(status)) {
      return {
        allowed: false,
        reason: `Cannot mark vibe check complete from status: ${status}. Must have invite sent or be scheduled.`,
      };
    }
    return { allowed: true };
  }),
  canSendInterviewInvite: vi.fn((status: string) => {
    if (status !== "pending") {
      return {
        allowed: false,
        reason: `Cannot send vibe check invite from status: ${status}. Application must be pending.`,
      };
    }
    return { allowed: true };
  }),
}));

// Mock app-url
vi.mock("@/lib/app-url", () => ({
  getAppUrl: vi.fn(() => "https://example.com"),
}));

// Mock camp config
vi.mock("@playa-os/portal-data/config/camp", () => ({
  getCampBranding: vi.fn(() => ({
    name: "Test Camp",
    givebutterUrl: "https://givebutter.com/test",
    inboundDomain: "mail.example.com",
  })),
}));

// Mock auth context
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

// --- Drizzle mock ---
const drizzleSelectQueue: unknown[][] = [];
const drizzleExecuteQueue: unknown[] = [];
const drizzleFindFirstQueue: unknown[] = [];
const drizzleFindManyQueue: unknown[] = [];

// Seed the queues for the sendInterviewInvite happy path:
// app row → profile status → interviewer (default scheduling) → profile for email.
// Pass an emailProfile to test name/email variants.
function seedSuccessfulInvite(
  emailProfile: { name: string | null; email: string | null } = { name: "Test User", email: "test@example.com" },
) {
  drizzleExecuteQueue.push([{ interviewer_id: "auto-i" }]);
  drizzleSelectQueue.push(
    [{ userId: "user-1", status: "pending", assignedInterviewerId: null }],
    [{ status: "pending" }],
    [{ schedulingType: "default", externalSchedulingUrl: null }],
    [emailProfile],
  );
}

vi.mock("@playa-os/db/client", () => {
  // biome-ignore lint/suspicious/noExplicitAny: mock chain builder requires dynamic property access
  function createDrizzleChain(getResult: () => unknown): any {
    // biome-ignore lint/suspicious/noExplicitAny: mock chain builder requires dynamic property access
    const self: Record<string, any> = {};
    for (const m of [
      "from",
      "where",
      "set",
      "values",
      "returning",
      "onConflictDoUpdate",
      "onConflictDoNothing",
      "limit",
      "orderBy",
      "leftJoin",
    ]) {
      self[m] = vi.fn(() => self);
    }
    // biome-ignore lint/suspicious/noThenProperty: mock Drizzle chain must be awaitable
    self.then = (resolve: (val: unknown) => void, reject?: (err: unknown) => void) => {
      try {
        resolve(getResult());
      } catch (e) {
        if (reject) reject(e);
      }
    };
    return self;
  }

  // biome-ignore lint/suspicious/noExplicitAny: Drizzle transaction type is complex
  const mockDb: Record<string, any> = {
    transaction: vi.fn(async (fn: (tx: Record<string, unknown>) => Promise<unknown>) => fn(mockDb)),
    select: vi.fn(() => createDrizzleChain(() => drizzleSelectQueue.shift() ?? [])),
    insert: vi.fn(() => createDrizzleChain(() => [])),
    update: vi.fn(() => createDrizzleChain(() => [])),
    delete: vi.fn(() => createDrizzleChain(() => [])),
    execute: vi.fn(async () => {
      // Match runtime shape: drizzle-orm/postgres-js returns a plain row
      // array, indexed via `result[0]?.col`. The previous default of
      // `{ rows: [] }` masked shape mismatches in callers.
      const next = drizzleExecuteQueue.shift();
      return next ?? [];
    }),
    query: {
      applications: {
        findFirst: vi.fn(async () => drizzleFindFirstQueue.shift() ?? null),
      },
      interviewers: {
        findFirst: vi.fn(async () => drizzleFindFirstQueue.shift() ?? null),
      },
      profiles: {
        findFirst: vi.fn(async () => drizzleFindFirstQueue.shift() ?? null),
        findMany: vi.fn(async () => drizzleFindManyQueue.shift() ?? []),
      },
      interviewerWorkload: {
        findMany: vi.fn(async () => drizzleFindManyQueue.shift() ?? []),
      },
    },
  };

  return { db: mockDb };
});

/** Helper: reset Drizzle mock state */
function resetDrizzleMock() {
  drizzleSelectQueue.length = 0;
  drizzleExecuteQueue.length = 0;
  drizzleFindFirstQueue.length = 0;
  drizzleFindManyQueue.length = 0;
}

import { db } from "@playa-os/db/client";
import { track } from "@playa-os/portal-data/analytics";
import { sendBrevoEvent } from "@playa-os/portal-data/analytics/destinations/brevo";
import { sendEmail } from "@playa-os/portal-data/email/client";
import { hasCampaignsIntegration } from "@playa-os/portal-data/email/providers/campaigns";
import { sendPush } from "@playa-os/portal-data/notifications/push";
import { invalidate } from "@playa-os/portal-infra/cache";

import {
  addInterviewNote,
  addRedFlag,
  approveApplication,
  assignInterviewer,
  checkCapacity,
  getActiveInterviewerCount,
  getAdminUsers,
  getApplications,
  getApprovedCount,
  getInterviewerWorkload,
  markInterviewComplete,
  rejectApplication,
  sendInterviewInvite,
  waitlistApplication,
} from "./actions";

describe("checkCapacity", () => {
  it("returns not at capacity when CAMP_CAPACITY is 0 or unset", async () => {
    const result = await checkCapacity();
    expect(result).toEqual({ atCapacity: false, current: 0, limit: 0 });
  });
});

describe("getApplications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("fetches all applications when status is 'all'", async () => {
    const mockApp = {
      application: { id: "app-1", status: "pending" },
      profile: { id: "user-1", name: "Test User", email: "test@example.com", phone: null },
      referred_by: null,
    };
    drizzleSelectQueue.push([mockApp]);

    const result = await getApplications("all");

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("app-1");
  });

  it("filters by status when not 'all'", async () => {
    const mockApp = {
      application: { id: "app-1", status: "pending" },
      profile: { id: "user-1", name: "Test User", email: "test@example.com", phone: null },
      referred_by: null,
    };
    drizzleSelectQueue.push([mockApp]);

    const result = await getApplications("pending");

    expect(result).toHaveLength(1);
  });

  it("returns empty array when no applications found", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications();

    expect(result).toEqual([]);
  });

  it("filters by search when provided", async () => {
    const mockApps = [
      {
        application: { id: "app-1", status: "pending" },
        profile: { id: "user-1", name: "Test User", email: "test@example.com", phone: null },
        referred_by: null,
      },
      {
        application: { id: "app-2", status: "pending" },
        profile: { id: "user-2", name: "Other User", email: "other@example.com", phone: null },
        referred_by: null,
      },
    ];
    drizzleSelectQueue.push(mockApps);

    const result = await getApplications({ search: "test" });

    expect(result).toHaveLength(1);
    expect(result[0].profile?.name).toBe("Test User");
  });
});

describe("sendInterviewInvite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("updates application status to invite_sent", async () => {
    seedSuccessfulInvite();

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
  });

  it("returns error if application not found", async () => {
    drizzleSelectQueue.push([]); // empty → application undefined

    const result = await sendInterviewInvite("nonexistent");

    expect(result).toEqual({ error: "Application not found" });
  });

  it("returns error on update failure", async () => {
    mockTransaction().mockRejectedValueOnce(new Error("Update failed"));

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ error: "Update failed" });
  });

  it("returns error if status does not allow sending invite", async () => {
    drizzleSelectQueue.push([{ userId: "user-1", status: "approved", assignedInterviewerId: null }]);

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({
      error: "Cannot send vibe check invite from status: approved. Application must be pending.",
    });
  });

  it("sends invite email when profile has email", async () => {
    seedSuccessfulInvite();

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "test@example.com",
        emailType: "interview_invite",
      }),
    );
  });

  it("uses external scheduling URL when interviewer has external scheduling type", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }],
      [{ status: "pending" }], // profile status
      [{ schedulingType: "external", externalSchedulingUrl: "https://calendly.com/interviewer" }],
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "test@example.com",
        emailType: "interview_invite",
      }),
    );
  });

  it("uses manual scheduling when interviewer has manual scheduling type", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }],
      [{ status: "pending" }], // profile status
      [{ schedulingType: "manual", externalSchedulingUrl: null }],
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "test@example.com",
        emailType: "interview_invite",
        replyTo: expect.stringContaining("reply-app-1@"),
      }),
    );
  });
});

describe("approveApplication", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    resetDrizzleMock();
    // approveApplication uses runWithCapGate (not db.transaction directly).
    // Call through so the tx callback runs against the mocked db.
    const { runWithCapGate } = await import("@playa-os/portal-data/gates/plan-limits");
    vi.mocked(runWithCapGate).mockImplementation((_orgId, _limitNames, action) => action(db));
  });

  it("approves application and updates profile", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", agreesToPrinciples: true, status: "invite_sent" }],
      [{ status: "invite_sent" }], // profile status
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await approveApplication("app-1");

    expect(result).toEqual({ success: true });
  });

  it("returns error if applicant has not agreed to principles", async () => {
    drizzleSelectQueue.push([{ userId: "user-1", agreesToPrinciples: false, status: "invite_sent" }]);

    const result = await approveApplication("app-1");

    expect(result).toEqual({ error: "Cannot approve: Applicant has not agreed to camp principles" });
  });

  it("returns error if application already has final status", async () => {
    drizzleSelectQueue.push([{ userId: "user-1", agreesToPrinciples: true, status: "approved" }]);

    const result = await approveApplication("app-1");

    expect(result).toEqual({ error: "Cannot approve: Application already has terminal status: approved" });
  });

  it("returns error if application not found", async () => {
    drizzleSelectQueue.push([]);

    const result = await approveApplication("app-1");

    expect(result).toEqual({ error: "Application not found" });
  });

  it("returns error on update failure", async () => {
    const { runWithCapGate } = await import("@playa-os/portal-data/gates/plan-limits");
    vi.mocked(runWithCapGate).mockRejectedValueOnce(new Error("DB error"));

    const result = await approveApplication("app-1");

    expect(result).toEqual({ error: "DB error" });
  });

  it("sends approval email when profile has email", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", agreesToPrinciples: true, status: "interviewed" }],
      [{ status: "interviewed" }], // profile status
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await approveApplication("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "test@example.com",
        emailType: "application_approved",
      }),
    );
  });

  it("rejects when org exceeds plan member limit", async () => {
    const { PlanLimitError } = await import("@playa-os/portal-infra/errors/errors");
    const { runWithCapGate } = await import("@playa-os/portal-data/gates/plan-limits");
    vi.mocked(runWithCapGate).mockRejectedValueOnce(
      new PlanLimitError({ limitName: "members", currentCount: 25, maxAllowed: 25, planName: "Free" }),
    );

    const result = await approveApplication("app-1");
    expect(result).toHaveProperty("error");
    expect((result as { error: string }).error).toContain("Free plan allows 25 members");
  });

  it("seeds member_commitments from the application's commitment values, skipping unknown/out-of-bounds", async () => {
    const { memberCommitments } = await import("@playa-os/db/schema");
    drizzleSelectQueue.push(
      [
        {
          userId: "user-1",
          agreesToPrinciples: true,
          status: "invite_sent",
          commitmentValues: { "c-1": 3, "c-2": true, "c-unknown": 9, "c-oob": 99 },
        },
      ],
      [{ status: "invite_sent" }], // profile status
      [
        // live defs: c-unknown absent (skipped); c-oob present but 99 > max 10 (skipped).
        { id: "c-1", dataType: "integer", minValue: 1, maxValue: 5 },
        { id: "c-2", dataType: "boolean", minValue: null, maxValue: null },
        { id: "c-oob", dataType: "integer", minValue: 0, maxValue: 10 },
      ],
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await approveApplication("app-1");

    expect(result).toEqual({ success: true });
    const commitmentInserts = vi.mocked(db.insert).mock.calls.filter((call) => call[0] === memberCommitments);
    // c-1 (3 ∈ [1,5]) and c-2 (true) are seeded; c-unknown (no def) and c-oob (99 > 10) are skipped.
    expect(commitmentInserts).toHaveLength(2);
  });
});

describe("rejectApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("rejects application with reason", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending" }],
      [{ status: "pending" }], // profile status
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await rejectApplication("app-1", "Not a good fit");

    expect(result).toEqual({ success: true });
  });

  it("returns error if application not found", async () => {
    drizzleSelectQueue.push([]);

    const result = await rejectApplication("app-1", "reason");

    expect(result).toEqual({ error: "Application not found" });
  });

  it("returns error on update failure", async () => {
    mockTransaction().mockRejectedValueOnce(new Error("DB error"));

    const result = await rejectApplication("app-1", "reason");

    expect(result).toEqual({ error: "DB error" });
  });

  it("returns error if status transition is invalid", async () => {
    const { assertValidTransition } = await import("@playa-os/portal-data/contracts");
    vi.mocked(assertValidTransition).mockImplementationOnce(() => {
      throw new Error(
        "Contract violation (precondition): Invalid application status transition: rejected → rejected. Allowed: [none]",
      );
    });
    drizzleSelectQueue.push([{ userId: "user-1", status: "rejected" }]);

    const result = await rejectApplication("app-1", "reason");

    expect(result).toEqual({
      error:
        "Contract violation (precondition): Invalid application status transition: rejected → rejected. Allowed: [none]",
    });
  });

  it("sends rejection email when profile has email", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending" }],
      [{ status: "pending" }], // profile status
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await rejectApplication("app-1", "Not a good fit");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "test@example.com",
        emailType: "application_rejected",
      }),
    );
  });
});

describe("waitlistApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("waitlists application and updates profile", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending" }],
      [{ status: "pending" }], // profile status
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await waitlistApplication("app-1");

    expect(result).toEqual({ success: true });
  });

  it("returns error if application not found", async () => {
    drizzleSelectQueue.push([]);

    const result = await waitlistApplication("app-1");

    expect(result).toEqual({ error: "Application not found" });
  });

  it("returns error on update failure", async () => {
    mockTransaction().mockRejectedValueOnce(new Error("Update failed"));

    const result = await waitlistApplication("app-1");

    expect(result).toEqual({ error: "Update failed" });
  });

  it("sends waitlist notification email when profile has email", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending" }],
      [{ status: "pending" }], // profile status
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await waitlistApplication("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "test@example.com",
        emailType: "application_waitlisted",
      }),
    );
  });
});

describe("markInterviewComplete", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("returns error if application not found", async () => {
    drizzleSelectQueue.push([]);

    const result = await markInterviewComplete("app-1");

    expect(result).toEqual({ error: "Application not found" });
  });

  it("marks interview as complete for invite_sent status", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "invite_sent" }],
      [{ status: "invite_sent" }], // profile status
    );

    const result = await markInterviewComplete("app-1");

    expect(result).toEqual({ success: true });
  });

  it("marks interview as complete for interview_scheduled status", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "interview_scheduled" }],
      [{ status: "interview_scheduled" }], // profile status
    );

    const result = await markInterviewComplete("app-1");

    expect(result).toEqual({ success: true });
  });

  it("returns error if status does not allow interview completion", async () => {
    drizzleSelectQueue.push([{ userId: "user-1", status: "pending" }]);

    const result = await markInterviewComplete("app-1");

    expect(result).toEqual({
      error: "Cannot mark vibe check complete from status: pending. Must have invite sent or be scheduled.",
    });
  });

  it("returns error on update failure", async () => {
    mockTransaction().mockRejectedValueOnce(new Error("DB error"));

    const result = await markInterviewComplete("app-1");

    expect(result).toEqual({ error: "DB error" });
  });
});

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
    // assignInterviewer calls db.query.interviewers.findFirst -> db.query.applications.findFirst -> db.query.profiles.findFirst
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

describe("getApprovedCount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("returns count of approved applications for current year", async () => {
    drizzleSelectQueue.push([{ count: 5 }]);

    const result = await getApprovedCount();
    expect(result).toBe(5);
  });

  it("returns 0 when count is null/empty", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApprovedCount();
    expect(result).toBe(0);
  });
});

describe("getAdminUsers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("returns list of admin users", async () => {
    const mockAdmins = [
      { id: "admin-1", name: "Admin One" },
      { id: "admin-2", name: "Admin Two" },
    ];
    drizzleFindManyQueue.push(mockAdmins);

    const result = await getAdminUsers();

    expect(result).toEqual(mockAdmins);
  });

  it("returns empty array when no admins found", async () => {
    drizzleFindManyQueue.push([]);

    const result = await getAdminUsers();

    expect(result).toEqual([]);
  });
});

describe("getInterviewerWorkload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("returns interviewer workload data", async () => {
    const mockWorkload = [
      { id: "i-1", name: "Interviewer 1", pendingInterviews: 2 },
      { id: "i-2", name: "Interviewer 2", pendingInterviews: 5 },
    ];
    drizzleSelectQueue.push(mockWorkload);

    const result = await getInterviewerWorkload();

    expect(result).toEqual(mockWorkload);
  });

  it("returns empty array when no workload data", async () => {
    drizzleSelectQueue.push([]);

    const result = await getInterviewerWorkload();

    expect(result).toEqual([]);
  });
});

// ========================================================================
// Additional branch coverage tests
// ========================================================================

describe("getApplications - additional filters", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("accepts object filters with status field", async () => {
    const mockApp = {
      application: { id: "app-1", status: "pending" },
      profile: { id: "user-1", name: "Test User", email: "test@example.com", phone: null },
      referred_by: null,
    };
    drizzleSelectQueue.push([mockApp]);

    const result = await getApplications({ status: "pending" });

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("app-1");
  });

  it("filters by virginBurner true", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications({ virginBurner: true });

    expect(result).toEqual([]);
  });

  it("filters by virginBurner false", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications({ virginBurner: false });

    expect(result).toEqual([]);
  });

  it("filters by hasReferral true (isNotNull)", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications({ hasReferral: true });

    expect(result).toEqual([]);
  });

  it("filters by hasReferral false (isNull)", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications({ hasReferral: false });

    expect(result).toEqual([]);
  });

  it("search matches by email when name does not match", async () => {
    const mockApps = [
      {
        application: { id: "app-1", status: "pending" },
        profile: { id: "user-1", name: "Alice Jones", email: "alice-special@example.com", phone: null },
        referred_by: null,
      },
      {
        application: { id: "app-2", status: "pending" },
        profile: { id: "user-2", name: "Bob Smith", email: "bob@example.com", phone: null },
        referred_by: null,
      },
    ];
    drizzleSelectQueue.push(mockApps);

    const result = await getApplications({ search: "alice-special" });

    expect(result).toHaveLength(1);
    expect(result[0].profile?.email).toBe("alice-special@example.com");
  });

  it("search filters out apps with null profile", async () => {
    const mockApps = [
      {
        application: { id: "app-1", status: "pending" },
        profile: null,
        referred_by: null,
      },
    ];
    drizzleSelectQueue.push(mockApps);

    const result = await getApplications({ search: "test" });

    expect(result).toHaveLength(0);
  });

  it("search filters out apps with null name and null email", async () => {
    const mockApps = [
      {
        application: { id: "app-1", status: "pending" },
        profile: { id: "user-1", name: null, email: undefined, phone: null },
        referred_by: null,
      },
    ];
    drizzleSelectQueue.push(mockApps);

    const result = await getApplications({ search: "test" });

    expect(result).toHaveLength(0);
  });

  it("returns all when called with no arguments", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications();

    expect(result).toEqual([]);
  });

  it("returns all when called with undefined", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications(undefined);

    expect(result).toEqual([]);
  });
});

describe("sendInterviewInvite - additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("skips email when profile has no email", async () => {
    seedSuccessfulInvite({ name: null, email: null });

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(sendPush).not.toHaveBeenCalled();
  });

  it("uses 'Applicant' as firstName when profileName is null", async () => {
    seedSuccessfulInvite({ name: null, email: "test@example.com" });

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "test@example.com",
      }),
    );
  });

  it("auto-assigns interviewer via get_next_interviewer when none assigned", async () => {
    drizzleExecuteQueue.push([{ interviewer_id: "auto-interviewer-1" }]);
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: null }],
      [{ status: "pending" }], // profile status
      // interviewer lookup for auto-assigned interviewer
      [{ schedulingType: "default", externalSchedulingUrl: null }],
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
  });

  it("returns error when get_next_interviewer returns no rows (PLA-300 AC)", async () => {
    // Auto-assignment returns no interviewer → AC requires aborting the
    // invite rather than silently sending one with no assigned interviewer.
    drizzleExecuteQueue.push([]);
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: null }],
      [{ status: "pending" }], // profile status
    );

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ error: "No active interviewers available" });
    // Verify the abort is complete — no email/push sent, no audit log,
    // no cache invalidation. Without these the function could still
    // partially succeed and a regression would slip through.
    expect(sendEmail).not.toHaveBeenCalled();
    expect(sendPush).not.toHaveBeenCalled();
    expect(invalidate.adminApplications).not.toHaveBeenCalled();
  });

  it("returns 'Unknown error' when non-Error is thrown", async () => {
    mockTransaction().mockRejectedValueOnce("string error");

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ error: "Unknown error" });
  });

  it("uses default booking URL when interviewer has non-external, non-manual scheduling type", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }],
      [{ status: "pending" }], // profile status
      [{ schedulingType: "default", externalSchedulingUrl: null }], // default scheduling
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "test@example.com",
        replyTo: undefined,
      }),
    );
  });

  it("does not use external URL when schedulingType is external but URL is null", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }],
      [{ status: "pending" }], // profile status
      [{ schedulingType: "external", externalSchedulingUrl: null }], // external but no URL
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    // Should use the default booking URL, not external
    expect(sendEmail).toHaveBeenCalled();
  });

  it("sends push notification after email when profile has email", async () => {
    seedSuccessfulInvite();

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["user-1"],
        category: "interview_invite",
      }),
    );
  });

  it("calls invalidate and track on success", async () => {
    seedSuccessfulInvite({ name: null, email: null });

    await sendInterviewInvite("app-1");

    expect(invalidate.adminApplications).toHaveBeenCalled();
    expect(invalidate.adminApplicationDetail).toHaveBeenCalledWith("app-1");
    expect(track).toHaveBeenCalled();
  });
});

describe("approveApplication - additional branches", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    resetDrizzleMock();
    const { runWithCapGate } = await import("@playa-os/portal-data/gates/plan-limits");
    vi.mocked(runWithCapGate).mockImplementation((_orgId, _limitNames, action) => action(db));
  });

  it("skips email and brevo when profile has no email", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", agreesToPrinciples: true, status: "interviewed" }],
      [{ status: "interviewed" }], // profile status
      [{ name: null, email: null }], // no email
    );

    const result = await approveApplication("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(sendPush).not.toHaveBeenCalled();
    expect(sendBrevoEvent).not.toHaveBeenCalled();
  });

  it("sends brevo event when profile has email", async () => {
    vi.mocked(hasCampaignsIntegration).mockResolvedValueOnce(true);
    drizzleSelectQueue.push(
      [{ userId: "user-1", agreesToPrinciples: true, status: "interviewed" }],
      [{ status: "interviewed" }], // profile status
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await approveApplication("app-1");

    expect(result).toEqual({ success: true });
    expect(sendBrevoEvent).toHaveBeenCalledWith("test@example.com", "member_approved");
  });

  it("uses 'Camper' as firstName when profileName is null", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", agreesToPrinciples: true, status: "interviewed" }],
      [{ status: "interviewed" }], // profile status
      [{ name: null, email: "test@example.com" }], // no name
    );

    const result = await approveApplication("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalled();
  });

  it("returns 'Unknown error' when non-Error is thrown", async () => {
    const { runWithCapGate } = await import("@playa-os/portal-data/gates/plan-limits");
    vi.mocked(runWithCapGate).mockRejectedValueOnce(42);

    const result = await approveApplication("app-1");

    expect(result).toEqual({ error: "Unknown error" });
  });

  it("sends push notification on approval", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", agreesToPrinciples: true, status: "interviewed" }],
      [{ status: "interviewed" }], // profile status
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await approveApplication("app-1");

    expect(result).toEqual({ success: true });
    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["user-1"],
        category: "application_approved",
      }),
    );
  });

  it("calls invalidate and track on success", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", agreesToPrinciples: true, status: "interviewed" }],
      [{ status: "interviewed" }], // profile status
      [{ name: null, email: null }], // no email
    );

    await approveApplication("app-1");

    expect(invalidate.adminApplications).toHaveBeenCalled();
    expect(invalidate.adminApplicationDetail).toHaveBeenCalledWith("app-1");
    expect(track).toHaveBeenCalled();
  });
});

describe("rejectApplication - additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("skips email when profile has no email", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending" }],
      [{ status: "pending" }], // profile status
      [{ name: null, email: null }], // no email
    );

    const result = await rejectApplication("app-1", "Not a good fit");

    expect(result).toEqual({ success: true });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(sendPush).not.toHaveBeenCalled();
  });

  it("uses 'Applicant' as firstName when profileName is null", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending" }],
      [{ status: "pending" }], // profile status
      [{ name: null, email: "test@example.com" }], // no name
    );

    const result = await rejectApplication("app-1", "reason");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalled();
  });

  it("returns 'Unknown error' when non-Error is thrown", async () => {
    mockTransaction().mockRejectedValueOnce(null);

    const result = await rejectApplication("app-1", "reason");

    expect(result).toEqual({ error: "Unknown error" });
  });

  it("sends push notification on rejection", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending" }],
      [{ status: "pending" }], // profile status
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await rejectApplication("app-1", "reason");

    expect(result).toEqual({ success: true });
    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["user-1"],
        category: "application_rejected",
      }),
    );
  });

  it("calls invalidate and track on success", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending" }],
      [{ status: "pending" }], // profile status
      [{ name: null, email: null }],
    );

    await rejectApplication("app-1", "reason");

    expect(invalidate.adminApplications).toHaveBeenCalled();
    expect(invalidate.adminApplicationDetail).toHaveBeenCalledWith("app-1");
    expect(track).toHaveBeenCalled();
  });
});

describe("waitlistApplication - additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("waitlists with a reason", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending" }],
      [{ status: "pending" }], // profile status
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await waitlistApplication("app-1", "At capacity");

    expect(result).toEqual({ success: true });
  });

  it("waitlists without a reason (empty details)", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending" }],
      [{ status: "pending" }], // profile status
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await waitlistApplication("app-1");

    expect(result).toEqual({ success: true });
  });

  it("skips email when profile has no email", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending" }],
      [{ status: "pending" }], // profile status
      [{ name: null, email: null }], // no email
    );

    const result = await waitlistApplication("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(sendPush).not.toHaveBeenCalled();
  });

  it("uses 'Applicant' as firstName when profileName is null", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending" }],
      [{ status: "pending" }], // profile status
      [{ name: null, email: "test@example.com" }], // no name
    );

    const result = await waitlistApplication("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalled();
  });

  it("returns 'Unknown error' when non-Error is thrown", async () => {
    mockTransaction().mockRejectedValueOnce(undefined);

    const result = await waitlistApplication("app-1");

    expect(result).toEqual({ error: "Unknown error" });
  });

  it("sends push notification on waitlist", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending" }],
      [{ status: "pending" }], // profile status
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await waitlistApplication("app-1");

    expect(result).toEqual({ success: true });
    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["user-1"],
        category: "application_waitlisted",
      }),
    );
  });

  it("calls invalidate and track on success", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending" }],
      [{ status: "pending" }], // profile status
      [{ name: null, email: null }],
    );

    await waitlistApplication("app-1");

    expect(invalidate.adminApplications).toHaveBeenCalled();
    expect(invalidate.adminApplicationDetail).toHaveBeenCalledWith("app-1");
    expect(track).toHaveBeenCalled();
  });
});

describe("markInterviewComplete - additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("returns 'Unknown error' when non-Error is thrown", async () => {
    mockTransaction().mockRejectedValueOnce(123);

    const result = await markInterviewComplete("app-1");

    expect(result).toEqual({ error: "Unknown error" });
  });

  it("calls invalidate and track on success", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "invite_sent" }],
      [{ status: "invite_sent" }], // profile status
    );

    await markInterviewComplete("app-1");

    expect(invalidate.adminApplications).toHaveBeenCalled();
    expect(invalidate.adminApplicationDetail).toHaveBeenCalledWith("app-1");
    expect(track).toHaveBeenCalled();
  });

  it("returns error when canMarkInterviewComplete reason is undefined", async () => {
    const { canMarkInterviewComplete } = await import("@playa-os/portal-data/contracts");
    vi.mocked(canMarkInterviewComplete).mockReturnValueOnce({
      allowed: false,
      reason: undefined,
    } as ReturnType<typeof canMarkInterviewComplete>);
    drizzleSelectQueue.push([{ userId: "user-1", status: "approved" }]);

    const result = await markInterviewComplete("app-1");

    expect(result).toEqual({ error: "Cannot mark vibe check complete" });
  });
});

describe("assignInterviewer - additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("returns error when db operation throws", async () => {
    vi.mocked(db.update).mockImplementationOnce(() => {
      throw new Error("DB connection failed");
    });

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ error: "DB connection failed" });
  });

  it("returns 'Unknown error' when non-Error is thrown in catch", async () => {
    vi.mocked(db.update).mockImplementationOnce(() => {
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

describe("sendInterviewInvite - canSendInterviewInvite reason fallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("returns fallback error when canSendInterviewInvite reason is undefined", async () => {
    const { canSendInterviewInvite } = await import("@playa-os/portal-data/contracts");
    vi.mocked(canSendInterviewInvite).mockReturnValueOnce({
      allowed: false,
      reason: undefined,
    } as ReturnType<typeof canSendInterviewInvite>);
    drizzleSelectQueue.push([{ userId: "user-1", status: "approved", assignedInterviewerId: null }]);

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ error: "Cannot send vibe check invite" });
  });
});

// NOTE: checkCapacity with CAMP_CAPACITY > 0 and approveApplication capacity-reached branches
// require CAMP_CAPACITY env var to be set before module evaluation.
// These code paths cannot be tested without module re-evaluation since CAMP_CAPACITY is
// computed as a module-level constant at import time.

describe("getActiveInterviewerCount", () => {
  beforeEach(() => {
    resetDrizzleMock();
  });

  it("returns 0 when no active interviewers", async () => {
    drizzleSelectQueue.push([{ count: 0 }]);
    const result = await getActiveInterviewerCount();
    expect(result).toBe(0);
  });

  it("returns the count of active interviewers scoped to the org", async () => {
    drizzleSelectQueue.push([{ count: 3 }]);
    const result = await getActiveInterviewerCount();
    expect(result).toBe(3);
  });

  it("returns 0 when select result is empty", async () => {
    drizzleSelectQueue.push([]);
    const result = await getActiveInterviewerCount();
    expect(result).toBe(0);
  });
});
