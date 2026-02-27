import { beforeEach, describe, expect, it, vi } from "vitest";

// Typed helpers for mocking db.transaction — avoids biome noExplicitAny lint errors
// biome-ignore lint/suspicious/noExplicitAny: Drizzle transaction type is complex; mock needs type bypass
const mockTransaction = () => vi.mocked(db.transaction as any);
// biome-ignore lint/suspicious/noExplicitAny: callback signature varies per test
const txPassthrough = async (fn: any) => fn(db);

// Mock next/cache (storyblok/email-content uses unstable_cache)
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: <T>(fn: () => T) => fn,
}));

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));

// Mock email sending
vi.mock("@/lib/email/client", () => ({
  sendEmail: vi.fn(() => Promise.resolve()),
}));

// Mock email templates
vi.mock("@/lib/email/templates/application-status", () => ({
  ApplicationStatusEmail: vi.fn(() => "mocked-email"),
}));

// Mock Brevo analytics (approveApplication calls sendBrevoEvent)
vi.mock("@/lib/analytics/destinations/brevo", () => ({
  sendBrevoEvent: vi.fn(),
}));

// Mock Sanity email content (source imports getEmailSendProps)
vi.mock("@/lib/sanity/email-content", () => ({
  getEmailSendProps: vi.fn(
    (_templateId: string, _vars: Record<string, string>, options: { defaultSubject: string }) =>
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
vi.mock("@/lib/cache", () => ({
  invalidate: {
    adminApplications: vi.fn(),
    adminProfiles: vi.fn(),
  },
}));

// Mock queries
vi.mock("@/lib/queries", () => ({
  getProfileById: vi.fn(() => Promise.resolve({ data: { id: "admin-1", name: "Admin User" }, error: null })),
}));

// Mock push notifications
vi.mock("@/lib/notifications/push", () => ({
  sendPush: vi.fn().mockResolvedValue(undefined),
  pushNoop: vi.fn(),
}));

// Mock analytics
vi.mock("@/lib/analytics", () => ({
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

// Mock Brevo (sendBrevoEvent imported by actions.ts; module reads env at import time)
vi.mock("@/lib/analytics/destinations/brevo", () => ({
  sendBrevoEvent: vi.fn(),
}));

// Mock Sanity email content (getEmailSendProps; Sanity client errors without env vars)
vi.mock("@/lib/sanity/email-content", () => ({
  getEmailSendProps: vi.fn(
    (_templateId: string, _vars: Record<string, string>, options: { defaultSubject: string }) =>
      Promise.resolve({
        subject: options.defaultSubject,
        baseContent: {
          logoImage: "",
          logoText: "Camp",
          footerText: "Camp Theme Camp",
          footerUrl: "https://example.com",
          footerUrlText: "example.com",
          noreplyText: "Do not reply.",
          contactEmail: "info@example.com",
        },
        templateContent: null,
      }),
  ),
}));

// Mock logger (storyblok/email-content uses logWarning when token missing)
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

// --- Drizzle mock ---
// Functions that now use Drizzle: sendInterviewInvite, approveApplication,
// rejectApplication, waitlistApplication, markInterviewComplete
const drizzleSelectQueue: unknown[][] = [];
const drizzleExecuteQueue: unknown[][] = [];

vi.mock("@/lib/drizzle", () => {
  function createDrizzleChain(getResult: () => unknown) {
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

  const mockDb: Record<string, unknown> = {
    transaction: vi.fn(async (fn: (tx: Record<string, unknown>) => Promise<unknown>) => fn(mockDb)),
    select: vi.fn(() => createDrizzleChain(() => drizzleSelectQueue.shift() ?? [])),
    insert: vi.fn(() => createDrizzleChain(() => [])),
    update: vi.fn(() => createDrizzleChain(() => [])),
    execute: vi.fn(async () => drizzleExecuteQueue.shift() ?? []),
  };

  return { db: mockDb };
});

/** Helper: reset Drizzle mock state and restore default transaction behavior */
function resetDrizzleMock() {
  drizzleSelectQueue.length = 0;
  drizzleExecuteQueue.length = 0;
}

// Mock data
const mockApplicationData = {
  id: "app-1",
  user_id: "user-1",
  status: "pending",
  assigned_interviewer_id: null,
  profile: { id: "user-1", name: "Test User", email: "test@example.com" },
  interviewer_notes: [],
};

const mockAdminData = { id: "admin-1", name: "Admin User" };

// Setup chainable mock helpers
const mockSingleAdmin = vi.fn();
const mockSingleApplication = vi.fn();
const mockUpdateResult = vi.fn();
const mockOrderResult = vi.fn();
const mockGetUser = vi.fn();

// Create a chainable mock for Supabase queries
function createChainableMock() {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {};

  chain.select = vi.fn(() => chain);
  chain.insert = vi.fn(() => chain);
  chain.update = vi.fn(() => ({
    eq: vi.fn(() => mockUpdateResult()),
  }));
  chain.eq = vi.fn(() => chain);
  chain.in = vi.fn(() => chain);
  chain.order = vi.fn(() => {
    // Return a thenable object that supports both await (for "all") and .eq() (for filtered)
    const result = Object.assign(Promise.resolve(mockOrderResult()), {
      eq: vi.fn(() => mockOrderResult()),
    });
    return result;
  });
  chain.single = mockSingleApplication;

  return chain;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() => {
    const chain = createChainableMock();
    return Promise.resolve({
      from: vi.fn((table: string) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: mockSingleAdmin,
              })),
            })),
            update: vi.fn(() => ({
              eq: vi.fn(() => Promise.resolve({ error: null })),
            })),
          };
        }
        if (table === "application_audit_logs") {
          return {
            insert: vi.fn(() => Promise.resolve({ error: null })),
          };
        }
        return chain;
      }),
      auth: {
        getUser: mockGetUser,
      },
    });
  }),
  createServiceClient: vi.fn(() => {
    return {
      from: vi.fn((table: string) => {
        if (table === "applications") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() => {
                  // Return a thenable object that supports both await (for "all") and .eq() (for filtered)
                  const result = Object.assign(Promise.resolve(mockOrderResult()), {
                    eq: vi.fn(() => mockOrderResult()),
                  });
                  return result;
                }),
                single: mockSingleApplication,
              })),
            })),
            update: vi.fn(() => ({
              eq: vi.fn(() => mockUpdateResult()),
            })),
          };
        }
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: mockSingleAdmin,
              })),
            })),
            update: vi.fn(() => ({
              eq: vi.fn(() => Promise.resolve({ error: null })),
            })),
          };
        }
        if (table === "interviewers") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn(() => Promise.resolve({ data: null, error: null })),
              })),
            })),
          };
        }
        if (table === "application_audit_logs") {
          return {
            insert: vi.fn(() => Promise.resolve({ error: null })),
          };
        }
        return {};
      }),
      rpc: vi.fn(() => Promise.resolve({ data: "interviewer-1", error: null })),
      auth: {
        getUser: mockGetUser,
      },
    };
  }),
}));

import { db } from "@/lib/drizzle";
import { sendEmail } from "@/lib/email/client";
import { sendPush } from "@/lib/notifications/push";
import { createServiceClient } from "@/lib/supabase/server";

import {
  addInterviewNote,
  addRedFlag,
  approveApplication,
  assignInterviewer,
  checkCapacity,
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
  });

  it("fetches all applications when status is 'all'", async () => {
    mockOrderResult.mockResolvedValue({
      data: [mockApplicationData],
      error: null,
    });

    const result = await getApplications("all");

    expect(result).toEqual([mockApplicationData]);
  });

  it("filters by status when not 'all'", async () => {
    mockOrderResult.mockResolvedValue({
      data: [{ ...mockApplicationData, status: "pending" }],
      error: null,
    });

    const result = await getApplications("pending");

    expect(result).toHaveLength(1);
    expect(result[0].status).toBe("pending");
  });

  it("returns empty array on error", async () => {
    mockOrderResult.mockResolvedValue({
      data: null,
      error: { message: "Database error" },
    });

    const result = await getApplications();

    expect(result).toEqual([]);
  });

  it("filters by search when provided", async () => {
    mockOrderResult.mockResolvedValue({
      data: [
        mockApplicationData,
        { ...mockApplicationData, id: "app-2", profile: { name: "Other User", email: "other@example.com" } },
      ],
      error: null,
    });

    const result = await getApplications({ search: "test" });

    expect(result).toHaveLength(1);
    expect((result[0].profile as { name?: string })?.name).toBe("Test User");
  });
});

describe("sendInterviewInvite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
    });
  });

  it("updates application status to invite_sent", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: null }],
      [{ status: "pending" }], // profile status
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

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
});

describe("approveApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
    });
  });

  it("returns error if not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const result = await approveApplication("app-1");

    expect(result).toEqual({ error: "Not authenticated" });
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
});

describe("rejectApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
    });
  });

  it("returns error if not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const result = await rejectApplication("app-1", "reason");

    expect(result).toEqual({ error: "Not authenticated" });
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
});

describe("addInterviewNote", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
    });
  });

  it("returns error if not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const result = await addInterviewNote("app-1", "note");

    expect(result).toEqual({ error: "Not authenticated" });
  });

  it("adds note to existing notes", async () => {
    mockSingleAdmin.mockResolvedValue({
      data: mockAdminData,
      error: null,
    });
    mockSingleApplication.mockResolvedValue({
      data: { interviewer_notes: [{ note: "Previous" }] },
      error: null,
    });
    mockUpdateResult.mockResolvedValue({ error: null });

    const result = await addInterviewNote("app-1", "New note");

    expect(result).toEqual({ success: true });
  });

  it("creates notes array if none exist", async () => {
    mockSingleAdmin.mockResolvedValue({
      data: mockAdminData,
      error: null,
    });
    mockSingleApplication.mockResolvedValue({
      data: { interviewer_notes: null },
      error: null,
    });
    mockUpdateResult.mockResolvedValue({ error: null });

    const result = await addInterviewNote("app-1", "First note");

    expect(result).toEqual({ success: true });
  });

  it("returns error if application not found", async () => {
    mockSingleAdmin.mockResolvedValue({
      data: mockAdminData,
      error: null,
    });
    mockSingleApplication.mockResolvedValue({
      data: null,
      error: null,
    });

    const result = await addInterviewNote("app-1", "note");

    expect(result).toEqual({ error: "Application not found" });
  });
});

describe("waitlistApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
    });
  });

  it("returns error if not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const result = await waitlistApplication("app-1");

    expect(result).toEqual({ error: "Not authenticated" });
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

  it("returns error if status transition is invalid", async () => {
    drizzleSelectQueue.push([{ userId: "user-1", status: "approved" }]);

    const result = await waitlistApplication("app-1");

    expect(result).toEqual({
      error:
        "Contract violation (precondition): Invalid application status transition: approved → waitlisted. Allowed: [none]",
    });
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

// Helper to build a service client mock with custom table handling
function createMockServiceClient(overrides: Record<string, () => unknown> = {}) {
  return {
    from: vi.fn((table: string) => {
      if (overrides[table]) {
        return overrides[table]();
      }
      if (table === "applications") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: vi.fn(() => {
                const result = Object.assign(Promise.resolve(mockOrderResult()), {
                  eq: vi.fn(() => mockOrderResult()),
                });
                return result;
              }),
              single: mockSingleApplication,
              head: vi.fn(() => Promise.resolve({ count: 0 })),
            })),
            count: "exact",
          })),
          update: vi.fn(() => ({
            eq: vi.fn(() => mockUpdateResult()),
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockSingleAdmin,
              order: vi.fn(() => Promise.resolve({ data: [], error: null })),
            })),
          })),
          update: vi.fn(() => ({
            eq: vi.fn(() => Promise.resolve({ error: null })),
          })),
        };
      }
      if (table === "interviewers") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn(() => Promise.resolve({ data: null, error: null })),
            })),
          })),
        };
      }
      if (table === "application_audit_logs") {
        return {
          insert: vi.fn(() => Promise.resolve({ error: null })),
        };
      }
      if (table === "interviewer_workload") {
        return {
          select: vi.fn(() => ({
            order: vi.fn(() => Promise.resolve({ data: [], error: null })),
          })),
        };
      }
      return {};
    }),
    rpc: vi.fn(() => Promise.resolve({ data: "interviewer-1", error: null })),
    auth: {
      getUser: mockGetUser,
    },
  };
}

describe("getApprovedCount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns count of approved applications for current year", async () => {
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => Promise.resolve({ count: 5 })),
          })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const result = await getApprovedCount();
    expect(result).toBe(5);
  });

  it("returns 0 when count is null", async () => {
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => Promise.resolve({ count: null })),
          })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const result = await getApprovedCount();
    expect(result).toBe(0);
  });
});

describe("assignInterviewer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
  });

  it("returns error if not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ error: "Not authenticated" });
  });

  it("assigns interviewer and creates audit log", async () => {
    mockUpdateResult.mockResolvedValue({ error: null });

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ success: true });
  });

  it("returns error on update failure", async () => {
    mockUpdateResult.mockResolvedValue({
      error: { message: "Update failed" },
    });

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ error: "Update failed" });
  });

  it("handles null interviewer (unassign)", async () => {
    mockUpdateResult.mockResolvedValue({ error: null });

    const result = await assignInterviewer("app-1", null);

    expect(result).toEqual({ success: true });
    // sendEmail should not be called when interviewerId is null
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends push notification to assigned interviewer", async () => {
    const mockInterviewerSingle = vi.fn(() =>
      Promise.resolve({ data: { user_id: "interviewer-user-1" }, error: null }),
    );
    const mockApplicantSingle = vi.fn(() =>
      Promise.resolve({ data: { profile: { name: "Applicant Name" } }, error: null }),
    );

    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockApplicantSingle,
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      interviewers: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockInterviewerSingle,
          })),
        })),
      }),
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: null })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ success: true });
    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["interviewer-user-1"],
        category: "interviewer_assigned",
      }),
    );
  });

  it("does not send push if interviewer has no user_id", async () => {
    const mockInterviewerSingle = vi.fn(() => Promise.resolve({ data: { user_id: null }, error: null }));

    const mockServiceClient = createMockServiceClient({
      interviewers: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockInterviewerSingle,
          })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);
    mockUpdateResult.mockResolvedValue({ error: null });

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result).toEqual({ success: true });
    expect(sendPush).not.toHaveBeenCalled();
  });
});

describe("markInterviewComplete", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
  });

  it("returns error if not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const result = await markInterviewComplete("app-1");

    expect(result).toEqual({ error: "Not authenticated" });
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
      error: "Cannot mark interview complete from status: pending. Must have invite sent or be scheduled.",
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
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
  });

  it("returns error if not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const result = await addRedFlag("app-1", "Concerning behavior");

    expect(result).toEqual({ error: "Not authenticated" });
  });

  it("returns error if application not found", async () => {
    mockSingleApplication.mockResolvedValue({
      data: null,
      error: null,
    });

    const result = await addRedFlag("app-1", "Concerning behavior");

    expect(result).toEqual({ error: "Application not found" });
  });

  it("adds red flag to existing flags", async () => {
    mockSingleApplication.mockResolvedValue({
      data: { interview_red_flags: [{ flag: "Previous flag" }] },
      error: null,
    });
    mockUpdateResult.mockResolvedValue({ error: null });

    const result = await addRedFlag("app-1", "New flag");

    expect(result).toEqual({ success: true });
  });

  it("creates flags array if none exist", async () => {
    mockSingleApplication.mockResolvedValue({
      data: { interview_red_flags: null },
      error: null,
    });
    mockUpdateResult.mockResolvedValue({ error: null });

    const result = await addRedFlag("app-1", "First flag");

    expect(result).toEqual({ success: true });
  });

  it("returns error on update failure", async () => {
    mockSingleApplication.mockResolvedValue({
      data: { interview_red_flags: [] },
      error: null,
    });
    mockUpdateResult.mockResolvedValue({
      error: { message: "Update failed" },
    });

    const result = await addRedFlag("app-1", "Flag");

    expect(result).toEqual({ error: "Update failed" });
  });
});

describe("getAdminUsers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns list of admin users", async () => {
    const mockAdmins = [
      { id: "admin-1", name: "Admin One" },
      { id: "admin-2", name: "Admin Two" },
    ];
    const mockServiceClient = createMockServiceClient({
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            order: vi.fn(() => Promise.resolve({ data: mockAdmins })),
          })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const result = await getAdminUsers();

    expect(result).toEqual(mockAdmins);
  });

  it("returns empty array when no admins found", async () => {
    const mockServiceClient = createMockServiceClient({
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            order: vi.fn(() => Promise.resolve({ data: null })),
          })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const result = await getAdminUsers();

    expect(result).toEqual([]);
  });
});

describe("getInterviewerWorkload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns interviewer workload data", async () => {
    const mockWorkload = [
      { id: "i-1", name: "Interviewer 1", pending_interviews: 2 },
      { id: "i-2", name: "Interviewer 2", pending_interviews: 5 },
    ];
    const mockServiceClient = createMockServiceClient({
      interviewer_workload: () => ({
        select: vi.fn(() => ({
          order: vi.fn(() => Promise.resolve({ data: mockWorkload })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const result = await getInterviewerWorkload();

    expect(result).toEqual(mockWorkload);
  });

  it("returns empty array when no workload data", async () => {
    const mockServiceClient = createMockServiceClient({
      interviewer_workload: () => ({
        select: vi.fn(() => ({
          order: vi.fn(() => Promise.resolve({ data: null })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const result = await getInterviewerWorkload();

    expect(result).toEqual([]);
  });
});

describe("rejectApplication - additional cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
    });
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

describe("approveApplication - additional cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
    });
  });

  it("returns error on update failure", async () => {
    mockTransaction().mockRejectedValueOnce(new Error("DB error"));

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
});

describe("sendInterviewInvite - additional cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
    });
  });

  it("returns error if status does not allow sending invite", async () => {
    drizzleSelectQueue.push([{ userId: "user-1", status: "approved", assignedInterviewerId: null }]);

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({
      error: "Cannot send interview invite from status: approved. Application must be pending.",
    });
  });

  it("sends invite email when profile has email", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: null }],
      [{ status: "pending" }], // profile status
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

  it("uses external scheduling URL when interviewer has external scheduling type", async () => {
    // Drizzle tx: application + profile status + interviewer + profile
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
        replyTo: undefined,
      }),
    );
  });

  it("uses manual scheduling when interviewer has manual scheduling type", async () => {
    // Drizzle tx: application + profile status + interviewer + profile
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

describe("addInterviewNote - additional cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
    });
  });

  it("returns error on update failure", async () => {
    mockSingleApplication.mockResolvedValue({
      data: { interviewer_notes: [] },
      error: null,
    });
    mockUpdateResult.mockResolvedValue({
      error: { message: "Update failed" },
    });

    const result = await addInterviewNote("app-1", "note");

    expect(result).toEqual({ error: "Update failed" });
  });
});

describe("getApplications - filter branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("filters by virginBurner when provided", async () => {
    // Create a fully chainable mock that supports eq, not, is, and resolves the query
    const chainableResult = {
      data: [mockApplicationData],
      error: null,
    };
    const createChain = () => {
      const chain: Record<string, ReturnType<typeof vi.fn>> = {};
      chain.eq = vi.fn(() => chain);
      chain.not = vi.fn(() => chain);
      chain.is = vi.fn(() => chain);
      chain.order = vi.fn(() => Object.assign(Promise.resolve(chainableResult), chain));
      // biome-ignore lint/suspicious/noThenProperty: mock Supabase thenable chain
      chain.then = (resolve: (val: unknown) => void) => Promise.resolve(chainableResult).then(resolve);
      return chain;
    };

    const chain = createChain();
    const mockServiceClient = {
      from: vi.fn(() => ({
        select: vi.fn(() => chain),
      })),
    };
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const result = await getApplications({ virginBurner: true });

    expect(result).toEqual([mockApplicationData]);
    // virginBurner=true should call eq("burning_man_before", false)
    expect(chain.eq).toHaveBeenCalledWith("burning_man_before", false);
  });

  it("filters by hasReferral=true using not null", async () => {
    const chainableResult = {
      data: [mockApplicationData],
      error: null,
    };
    const createChain = () => {
      const chain: Record<string, ReturnType<typeof vi.fn>> = {};
      chain.eq = vi.fn(() => chain);
      chain.not = vi.fn(() => chain);
      chain.is = vi.fn(() => chain);
      chain.order = vi.fn(() => Object.assign(Promise.resolve(chainableResult), chain));
      // biome-ignore lint/suspicious/noThenProperty: mock Supabase thenable chain
      chain.then = (resolve: (val: unknown) => void) => Promise.resolve(chainableResult).then(resolve);
      return chain;
    };

    const chain = createChain();
    const mockServiceClient = {
      from: vi.fn(() => ({
        select: vi.fn(() => chain),
      })),
    };
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const result = await getApplications({ hasReferral: true });

    expect(result).toEqual([mockApplicationData]);
    expect(chain.not).toHaveBeenCalledWith("referred_by_user_id", "is", null);
  });

  it("filters by hasReferral=false using is null", async () => {
    const chainableResult = {
      data: [mockApplicationData],
      error: null,
    };
    const createChain = () => {
      const chain: Record<string, ReturnType<typeof vi.fn>> = {};
      chain.eq = vi.fn(() => chain);
      chain.not = vi.fn(() => chain);
      chain.is = vi.fn(() => chain);
      chain.order = vi.fn(() => Object.assign(Promise.resolve(chainableResult), chain));
      // biome-ignore lint/suspicious/noThenProperty: mock Supabase thenable chain
      chain.then = (resolve: (val: unknown) => void) => Promise.resolve(chainableResult).then(resolve);
      return chain;
    };

    const chain = createChain();
    const mockServiceClient = {
      from: vi.fn(() => ({
        select: vi.fn(() => chain),
      })),
    };
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const result = await getApplications({ hasReferral: false });

    expect(result).toEqual([mockApplicationData]);
    expect(chain.is).toHaveBeenCalledWith("referred_by_user_id", null);
  });
});
// NOTE: checkCapacity with CAMP_CAPACITY > 0 and approveApplication capacity-reached branches
// (lines 48-49, 262) require CAMP_CAPACITY env var to be set before module evaluation.
// These code paths cannot be tested without module re-evaluation since CAMP_CAPACITY is
// computed as a module-level constant at import time.
