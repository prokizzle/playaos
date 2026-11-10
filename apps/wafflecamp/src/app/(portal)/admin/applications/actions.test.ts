import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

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

vi.mock("@/lib/email/templates/interviewer-assigned", () => ({
  InterviewerAssignedEmail: vi.fn(() => "mocked-email"),
}));

// Mock cache invalidation
vi.mock("@/lib/cache", () => ({
  invalidate: {
    adminApplications: vi.fn(),
    adminProfiles: vi.fn(),
  },
}));

// The applications reads now go through the facade, which needs the acting
// member's session token (PLA-1189). The default `legacy` backend then runs the
// same mocked Supabase reads.
vi.mock("@/lib/playaos/token", () => ({
  getMemberToken: vi.fn().mockResolvedValue("test-token"),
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

vi.mock("@/lib/notifications/dispatcher", () => ({
  dispatchAdminNotification: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/app/(portal)/admin/contacts/actions", () => ({
  syncSingleContact: vi.fn().mockResolvedValue(undefined),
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

// Mock requireAuth — returns user object or throws AuthError
const mockRequireAuth = vi.fn().mockResolvedValue({ id: "user-1" });
vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
  unwrap: vi.fn((result: { data: unknown; error: unknown }, name: string) => {
    if (result.error) throw new Error((result.error as { message: string }).message);
    if (result.data === null) throw new Error(`${name} not found`);
    return result.data;
  }),
  unwrapMutation: vi.fn((result: { error: unknown }) => {
    if (result.error) throw new Error((result.error as { message: string }).message);
  }),
}));

// Mock logger (storyblok/email-content uses logWarning when token missing)
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

// Mock notification dispatcher used by approve/reject/waitlist/sendInvite
vi.mock("@/lib/notifications/dispatcher", () => ({
  dispatchAdminNotification: vi.fn(() => Promise.resolve()),
}));

// Mock contacts sync used by approveApplication
vi.mock("@/app/(portal)/admin/contacts/actions", () => ({
  syncSingleContact: vi.fn(() => Promise.resolve()),
}));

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
/** A filter chain that is awaitable at any point, like a Supabase query builder. */
interface FilterChain {
  eq: Mock;
  not: Mock;
  is: Mock;
  order: Mock;
  then: (resolve: (val: unknown) => void) => Promise<void>;
}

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

import { sendEmail } from "@/lib/email/client";
import { dispatchAdminNotification } from "@/lib/notifications/dispatcher";
import { createServiceClient } from "@/lib/supabase/server";

import {
  addInterviewNote,
  addRedFlag,
  approveApplication,
  assignInterviewer,
  checkCapacity,
  getAdminUsers,
  getApplications,
  getInterviewerWorkload,
  markInterviewComplete,
  rejectApplication,
  scheduleManualInterview,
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

    expect(result).toEqual([expect.objectContaining(mockApplicationData)]);
    expect(result[0].workflowCapabilities).toMatchObject({
      invite: { enabled: false },
      transitions: [
        { to: "approved", enabled: false },
        { to: "rejected", enabled: false },
      ],
    });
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

  it("rejects failed reads so canonical refresh cannot treat an outage as an empty queue", async () => {
    mockOrderResult.mockResolvedValue({
      data: null,
      error: { message: "Database error" },
    });

    await expect(getApplications()).rejects.toThrow("Applications could not be loaded.");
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

describe("approveApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
    });
  });

  it("returns error if not authenticated", async () => {
    mockRequireAuth.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await approveApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authenticated");
  });

  it("approves application and dispatches approved notification", async () => {
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi
              .fn()
              .mockResolvedValueOnce({
                data: { user_id: "member-1", agrees_to_principles: true, status: "interviewed" },
                error: null,
              })
              .mockResolvedValueOnce({
                data: { profile: { name: "Member One" } },
                error: null,
              }),
            eq: vi.fn(() => Promise.resolve({ count: 0, error: null })),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi
              .fn()
              .mockResolvedValueOnce({ data: { status: "interviewed" }, error: null })
              .mockResolvedValueOnce({ data: { name: "Member One", email: "member@example.com" }, error: null }),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      member_camp_years: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
            })),
          })),
        })),
        upsert: vi.fn(() => Promise.resolve({ error: null })),
      }),
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: null })),
      }),
    });

    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const result = await approveApplication("app-1");

    expect(result.success).toBe(true);
    expect(dispatchAdminNotification).toHaveBeenCalledWith(expect.objectContaining({ type: "application_approved" }));
  });

  it("returns conflict error when capacity is reached", async () => {
    vi.resetModules();
    vi.stubEnv("CAMP_CAPACITY", "1");
    const module = await import("./actions");

    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({
              data: { user_id: "member-1", agrees_to_principles: true, status: "interviewed" },
              error: null,
            }),
            eq: vi.fn(() => Promise.resolve({ count: 1, error: null })),
          })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: { status: "interviewed" }, error: null }),
          })),
        })),
      }),
    });

    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);
    const result = await module.approveApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("Camp is at capacity");
    }
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("returns not found when approving a missing application", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(createTransitionServiceClient({ application: null }) as never);

    const result = await approveApplication("missing-app");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Application not found");
  });

  it("returns validation error when principles are not agreed", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", agrees_to_principles: false, status: "interviewed" },
        profileStatus: "interviewed",
      }) as never,
    );

    const result = await approveApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Applicant has not agreed to camp principles");
  });

  it("returns profile read errors when approving", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", agrees_to_principles: true, status: "interviewed" },
        profileReadError: { message: "Profile read failed" },
      }) as never,
    );

    const result = await approveApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to read profile: Profile read failed");
  });

  it("returns application update errors when approving", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", agrees_to_principles: true, status: "interviewed" },
        profileStatus: "interviewed",
        applicationUpdateError: { message: "Application update failed" },
      }) as never,
    );

    const result = await approveApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to update application: Application update failed");
  });

  it("returns profile update errors when approving", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", agrees_to_principles: true, status: "interviewed" },
        profileStatus: "interviewed",
        profileUpdateError: { message: "Profile update failed" },
      }) as never,
    );

    const result = await approveApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to update profile: Profile update failed");
  });

  it("returns camp year errors when approving", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", agrees_to_principles: true, status: "interviewed" },
        profileStatus: "interviewed",
        campYearError: { message: "Camp year insert failed" },
      }) as never,
    );

    const result = await approveApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to insert member_camp_years: Camp year insert failed");
  });

  it("returns audit log errors when approving", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", agrees_to_principles: true, status: "interviewed" },
        profileStatus: "interviewed",
        auditError: { message: "Audit insert failed" },
      }) as never,
    );

    const result = await approveApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to insert audit log: Audit insert failed");
  });
});

describe("rejectApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
    });
  });

  it("returns error if not authenticated", async () => {
    mockRequireAuth.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await rejectApplication("app-1", "reason");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authenticated");
  });

  it("rejects application successfully and dispatches rejection notification", async () => {
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: { user_id: "user-1", status: "pending" }, error: null }),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi
              .fn()
              .mockResolvedValueOnce({ data: { status: "pending" }, error: null })
              .mockResolvedValueOnce({ data: { name: "User One", email: "user1@example.com" }, error: null }),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: null })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const result = await rejectApplication("app-1", "Not a fit");
    expect(result.success).toBe(true);
    expect(dispatchAdminNotification).toHaveBeenCalledWith(expect.objectContaining({ type: "application_rejected" }));
  });

  it("returns not found when rejecting a missing application", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(createTransitionServiceClient({ application: null }) as never);

    const result = await rejectApplication("missing-app", "reason");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Application not found");
  });

  it("returns profile read errors when rejecting", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "pending" },
        profileReadError: { message: "Profile read failed" },
      }) as never,
    );

    const result = await rejectApplication("app-1", "reason");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to read profile: Profile read failed");
  });

  it("returns application update errors when rejecting", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "pending" },
        applicationUpdateError: { message: "Application update failed" },
      }) as never,
    );

    const result = await rejectApplication("app-1", "reason");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to update application: Application update failed");
  });

  it("returns profile update errors when rejecting", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "pending" },
        profileUpdateError: { message: "Profile update failed" },
      }) as never,
    );

    const result = await rejectApplication("app-1", "reason");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to update profile: Profile update failed");
  });

  it("returns audit log errors when rejecting", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "pending" },
        auditError: { message: "Audit insert failed" },
      }) as never,
    );

    const result = await rejectApplication("app-1", "reason");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to insert audit log: Audit insert failed");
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
    mockRequireAuth.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await addInterviewNote("app-1", "note");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authenticated");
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

    expect(result.success).toBe(true);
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

    expect(result.success).toBe(true);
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

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Application not found");
  });
});

describe("waitlistApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
    });
  });

  it("returns error if not authenticated", async () => {
    mockRequireAuth.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await waitlistApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authenticated");
  });

  it("waitlists application successfully and dispatches waitlist notification", async () => {
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: { user_id: "user-1", status: "pending" }, error: null }),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi
              .fn()
              .mockResolvedValueOnce({ data: { status: "pending" }, error: null })
              .mockResolvedValueOnce({ data: { name: "User One", email: "user1@example.com" }, error: null }),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: null })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const result = await waitlistApplication("app-1", "Capacity buffer");
    expect(result.success).toBe(true);
    expect(dispatchAdminNotification).toHaveBeenCalledWith(expect.objectContaining({ type: "application_waitlisted" }));
  });

  it("waitlists application without optional reason", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "pending" },
      }) as never,
    );

    const result = await waitlistApplication("app-1");

    expect(result.success).toBe(true);
  });

  it("returns not found when waitlisting a missing application", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(createTransitionServiceClient({ application: null }) as never);

    const result = await waitlistApplication("missing-app");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Application not found");
  });

  it("returns profile read errors when waitlisting", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "pending" },
        profileReadError: { message: "Profile read failed" },
      }) as never,
    );

    const result = await waitlistApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to read profile: Profile read failed");
  });

  it("returns application update errors when waitlisting", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "pending" },
        applicationUpdateError: { message: "Application update failed" },
      }) as never,
    );

    const result = await waitlistApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to update application: Application update failed");
  });

  it("returns profile update errors when waitlisting", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "pending" },
        profileUpdateError: { message: "Profile update failed" },
      }) as never,
    );

    const result = await waitlistApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to update profile: Profile update failed");
  });

  it("returns audit log errors when waitlisting", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "pending" },
        auditError: { message: "Audit insert failed" },
      }) as never,
    );

    const result = await waitlistApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to insert audit log: Audit insert failed");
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
      if (table === "member_camp_years") {
        return {
          // approveApplication reads existing mcy row before upserting to avoid
          // clobbering values the member may have already set. Default: no row.
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
              })),
            })),
          })),
          upsert: vi.fn(() => Promise.resolve({ error: null })),
        };
      }
      if (table === "interview_bookings") {
        return {
          // Reassignment first READS confirmed bookings via
          // `.select("id").eq("application_id").eq("status","confirmed")`.
          // Returning one row keeps `confirmedBookings.length > 0` so the
          // re-invite + cancel + revert path runs.
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => Promise.resolve({ data: [{ id: "booking-1" }], error: null })),
            })),
          })),
          // The cancel is a separate `.update().eq().eq()` (no `.select()`),
          // resolving to `{ error }`.
          update: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => Promise.resolve({ error: null })),
            })),
          })),
        };
      }
      return {};
    }),
    rpc: vi.fn(() =>
      Promise.resolve<{ data: string | null; error: { message: string } | null }>({
        data: "interviewer-1",
        error: null,
      }),
    ),
    auth: {
      getUser: mockGetUser,
    },
  };
}

interface TransitionClientOptions {
  application?: Record<string, unknown> | null;
  applicationError?: { message: string } | null;
  profileStatus?: string | null;
  profileReadError?: { message: string } | null;
  profileSummary?: Record<string, unknown> | null;
  applicationUpdateError?: { message: string } | null;
  profileUpdateError?: { message: string } | null;
  campYearError?: { message: string } | null;
  auditError?: { message: string } | null;
}

function createTransitionServiceClient({
  application = { user_id: "user-1", status: "pending" },
  applicationError = null,
  profileStatus = "pending",
  profileReadError = null,
  profileSummary = { name: "User One", email: "user1@example.com" },
  applicationUpdateError = null,
  profileUpdateError = null,
  campYearError = null,
  auditError = null,
}: TransitionClientOptions = {}) {
  const profileSingle = vi
    .fn()
    .mockResolvedValueOnce({
      data: profileStatus === null ? null : { status: profileStatus },
      error: profileReadError,
    })
    .mockResolvedValueOnce({ data: profileSummary, error: null });

  return createMockServiceClient({
    applications: () => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: vi.fn().mockResolvedValue({ data: application, error: applicationError }),
          eq: vi.fn(() => Promise.resolve({ count: 0, error: null })),
        })),
      })),
      update: vi.fn(() => ({
        eq: vi.fn(() => Promise.resolve({ error: applicationUpdateError })),
      })),
    }),
    profiles: () => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: profileSingle,
        })),
      })),
      update: vi.fn(() => ({
        eq: vi.fn(() => Promise.resolve({ error: profileUpdateError })),
      })),
    }),
    member_camp_years: () => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
          })),
        })),
      })),
      upsert: vi.fn(() => Promise.resolve({ error: campYearError })),
    }),
    application_audit_logs: () => ({
      insert: vi.fn(() => Promise.resolve({ error: auditError })),
    }),
  });
}

describe("assignInterviewer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    // The function fetches current interviewer before updating
    mockSingleApplication.mockResolvedValue({
      data: { assigned_interviewer_id: null },
      error: null,
    });
  });

  it("returns error if not authenticated", async () => {
    mockRequireAuth.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authenticated");
  });

  it("assigns interviewer and creates audit log", async () => {
    mockUpdateResult.mockResolvedValue({ error: null });

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result.success).toBe(true);
  });

  it("returns success no-op when interviewer is unchanged", async () => {
    mockSingleApplication.mockResolvedValue({
      data: { assigned_interviewer_id: "interviewer-1" },
      error: null,
    });

    const result = await assignInterviewer("app-1", "interviewer-1");
    expect(result.success).toBe(true);
  });

  it("returns error on update failure", async () => {
    mockUpdateResult.mockResolvedValue({
      error: { message: "Update failed" },
    });

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Update failed");
  });

  it("handles null interviewer (unassign)", async () => {
    // Current application has an interviewer assigned
    mockSingleApplication.mockResolvedValue({
      data: { assigned_interviewer_id: "old-interviewer" },
      error: null,
    });
    mockUpdateResult.mockResolvedValue({ error: null });

    const result = await assignInterviewer("app-1", null);

    expect(result.success).toBe(true);
    // sendEmail should not be called when interviewerId is null
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("dispatches interviewer-assigned notification for assigned interviewer", async () => {
    const mockInterviewerSingle = vi.fn(() =>
      Promise.resolve({ data: { user_id: "interviewer-user-1" }, error: null }),
    );
    const mockInterviewerProfileSingle = vi.fn(() =>
      Promise.resolve({ data: { name: "Interview Person", email: "interviewer@example.com" }, error: null }),
    );
    const mockApplicantSingle = vi.fn(() =>
      Promise.resolve({ data: { profile: { name: "Applicant Name" } }, error: null }),
    );

    const mockCurrentApplication = vi.fn(() =>
      Promise.resolve({ data: { assigned_interviewer_id: null }, error: null }),
    );

    let applicationSelectCount = 0;
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: () => {
              applicationSelectCount++;
              // First call fetches current interviewer for audit log
              if (applicationSelectCount === 1) {
                return mockCurrentApplication();
              }
              // Subsequent calls are for getting applicant name
              return mockApplicantSingle();
            },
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
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockInterviewerProfileSingle,
          })),
        })),
      }),
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: null })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result.success).toBe(true);
    expect(dispatchAdminNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "interviewer_assigned",
      }),
    );
  });

  it("does not send email if interviewer has no user_id", async () => {
    const mockInterviewerSingle = vi.fn(() => Promise.resolve({ data: { user_id: null }, error: null }));

    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(() => Promise.resolve({ data: { assigned_interviewer_id: null }, error: null })),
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
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result.success).toBe(true);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("reassigns interviewer and cancels existing confirmed booking", async () => {
    const appUpdateEq = vi.fn(() => Promise.resolve({ error: null }));
    // Reassignment first READS confirmed bookings via `.select("id").eq().eq()`,
    // then CANCELS via a separate `.update().eq().eq()` (no `.select()`).
    const bookingReadEqStatus = vi.fn(() => Promise.resolve({ data: [{ id: "booking-1" }], error: null }));
    const bookingCancelEqStatus = vi.fn(() => Promise.resolve({ error: null }));
    const profileUpdateEq = vi.fn(() => Promise.resolve({ error: null }));

    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi
              .fn()
              .mockResolvedValueOnce({
                data: { assigned_interviewer_id: "old-interviewer", user_id: "member-1" },
                error: null,
              })
              .mockResolvedValueOnce({
                data: { profile: { name: "Applicant Name" } },
                error: null,
              }),
          })),
        })),
        update: vi.fn(() => ({
          eq: appUpdateEq,
        })),
      }),
      interview_bookings: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: bookingReadEqStatus,
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: bookingCancelEqStatus,
          })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: { name: "Interviewer", email: "int@example.com" }, error: null }),
          })),
        })),
        update: vi.fn(() => ({
          eq: profileUpdateEq,
        })),
      }),
      interviewers: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: { user_id: "new-interviewer" }, error: null }),
          })),
        })),
      }),
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: null })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const result = await assignInterviewer("app-1", "new-interviewer");
    expect(result.success).toBe(true);
    expect(profileUpdateEq).toHaveBeenCalledWith("id", "member-1");
    expect(bookingReadEqStatus).toHaveBeenCalledWith("status", "confirmed");
    expect(bookingCancelEqStatus).toHaveBeenCalledWith("status", "confirmed");
  });
});

describe("markInterviewComplete", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
  });

  it("returns error if not authenticated", async () => {
    mockRequireAuth.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await markInterviewComplete("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authenticated");
  });

  it("marks interview complete for invite_sent applications", async () => {
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: { user_id: "user-1", status: "invite_sent" }, error: null }),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: { status: "invite_sent" }, error: null }),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: null })),
      }),
    });

    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);
    const result = await markInterviewComplete("app-1");
    expect(result.success).toBe(true);
  });

  it("returns not found when marking a missing interview complete", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(createTransitionServiceClient({ application: null }) as never);

    const result = await markInterviewComplete("missing-app");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Application not found");
  });

  it("returns validation error for applications that cannot be marked interviewed", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "pending" },
      }) as never,
    );

    const result = await markInterviewComplete("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Cannot mark interview complete from status: pending");
  });

  it("returns profile read errors when marking interview complete", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "invite_sent" },
        profileReadError: { message: "Profile read failed" },
      }) as never,
    );

    const result = await markInterviewComplete("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to read profile: Profile read failed");
  });

  it("returns application update errors when marking interview complete", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "invite_sent" },
        profileStatus: "invite_sent",
        applicationUpdateError: { message: "Application update failed" },
      }) as never,
    );

    const result = await markInterviewComplete("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to update application: Application update failed");
  });

  it("returns profile update errors when marking interview complete", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "invite_sent" },
        profileStatus: "invite_sent",
        profileUpdateError: { message: "Profile update failed" },
      }) as never,
    );

    const result = await markInterviewComplete("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to update profile: Profile update failed");
  });

  it("returns audit log errors when marking interview complete", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "invite_sent" },
        profileStatus: "invite_sent",
        auditError: { message: "Audit insert failed" },
      }) as never,
    );

    const result = await markInterviewComplete("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to insert audit log: Audit insert failed");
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
    mockRequireAuth.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await addRedFlag("app-1", "Concerning behavior");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authenticated");
  });

  it("returns error if application not found", async () => {
    mockSingleApplication.mockResolvedValue({
      data: null,
      error: null,
    });

    const result = await addRedFlag("app-1", "Concerning behavior");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Application not found");
  });

  it("adds red flag to existing flags", async () => {
    mockSingleApplication.mockResolvedValue({
      data: { interview_red_flags: [{ flag: "Previous flag" }] },
      error: null,
    });
    mockUpdateResult.mockResolvedValue({ error: null });

    const result = await addRedFlag("app-1", "New flag");

    expect(result.success).toBe(true);
  });

  it("creates flags array if none exist", async () => {
    mockSingleApplication.mockResolvedValue({
      data: { interview_red_flags: null },
      error: null,
    });
    mockUpdateResult.mockResolvedValue({ error: null });

    const result = await addRedFlag("app-1", "First flag");

    expect(result.success).toBe(true);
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

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Update failed");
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

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Update failed");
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
      const chain: FilterChain = {
        eq: vi.fn(() => chain),
        not: vi.fn(() => chain),
        is: vi.fn(() => chain),
        order: vi.fn(() => Object.assign(Promise.resolve(chainableResult), chain)),
        // biome-ignore lint/suspicious/noThenProperty: mock Supabase thenable chain
        then: (resolve: (val: unknown) => void) => Promise.resolve(chainableResult).then(resolve),
      };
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

    expect(result).toEqual([expect.objectContaining(mockApplicationData)]);
    // virginBurner=true should call eq("burning_man_before", false)
    expect(chain.eq).toHaveBeenCalledWith("burning_man_before", false);
  });

  it("filters by hasReferral=true using not null", async () => {
    const chainableResult = {
      data: [mockApplicationData],
      error: null,
    };
    const createChain = () => {
      const chain: FilterChain = {
        eq: vi.fn(() => chain),
        not: vi.fn(() => chain),
        is: vi.fn(() => chain),
        order: vi.fn(() => Object.assign(Promise.resolve(chainableResult), chain)),
        // biome-ignore lint/suspicious/noThenProperty: mock Supabase thenable chain
        then: (resolve: (val: unknown) => void) => Promise.resolve(chainableResult).then(resolve),
      };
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

    expect(result).toEqual([expect.objectContaining(mockApplicationData)]);
    expect(chain.not).toHaveBeenCalledWith("referred_by_user_id", "is", null);
  });

  it("filters by hasReferral=false using is null", async () => {
    const chainableResult = {
      data: [mockApplicationData],
      error: null,
    };
    const createChain = () => {
      const chain: FilterChain = {
        eq: vi.fn(() => chain),
        not: vi.fn(() => chain),
        is: vi.fn(() => chain),
        order: vi.fn(() => Object.assign(Promise.resolve(chainableResult), chain)),
        // biome-ignore lint/suspicious/noThenProperty: mock Supabase thenable chain
        then: (resolve: (val: unknown) => void) => Promise.resolve(chainableResult).then(resolve),
      };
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

    expect(result).toEqual([expect.objectContaining(mockApplicationData)]);
    expect(chain.is).toHaveBeenCalledWith("referred_by_user_id", null);
  });
});

describe("scheduleManualInterview and sendInterviewInvite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("schedules manual interview and writes audit log", async () => {
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: { user_id: "user-1", status: "invite_sent" }, error: null }),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: { status: "invite_sent" }, error: null }),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: null })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const { scheduleManualInterview } = await import("./actions");
    const result = await scheduleManualInterview("app-1", "2026-06-01T10:00:00.000Z");
    expect(result.success).toBe(true);
  });

  it("returns not found when scheduling a missing manual interview", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(createTransitionServiceClient({ application: null }) as never);

    const { scheduleManualInterview } = await import("./actions");
    const result = await scheduleManualInterview("missing-app", "2026-06-01T10:00:00.000Z");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Application not found");
  });

  it("returns profile read errors when scheduling a manual interview", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "invite_sent" },
        profileReadError: { message: "Profile read failed" },
      }) as never,
    );

    const { scheduleManualInterview } = await import("./actions");
    const result = await scheduleManualInterview("app-1", "2026-06-01T10:00:00.000Z");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to read profile: Profile read failed");
  });

  it("returns application update errors when scheduling a manual interview", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "invite_sent" },
        profileStatus: "invite_sent",
        applicationUpdateError: { message: "Application update failed" },
      }) as never,
    );

    const { scheduleManualInterview } = await import("./actions");
    const result = await scheduleManualInterview("app-1", "2026-06-01T10:00:00.000Z");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to update application: Application update failed");
  });

  it("returns profile update errors when scheduling a manual interview", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "invite_sent" },
        profileStatus: "invite_sent",
        profileUpdateError: { message: "Profile update failed" },
      }) as never,
    );

    const { scheduleManualInterview } = await import("./actions");
    const result = await scheduleManualInterview("app-1", "2026-06-01T10:00:00.000Z");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to update profile: Profile update failed");
  });

  it("returns audit log errors when scheduling a manual interview", async () => {
    vi.mocked(createServiceClient).mockReturnValueOnce(
      createTransitionServiceClient({
        application: { user_id: "user-1", status: "invite_sent" },
        profileStatus: "invite_sent",
        auditError: { message: "Audit insert failed" },
      }) as never,
    );

    const { scheduleManualInterview } = await import("./actions");
    const result = await scheduleManualInterview("app-1", "2026-06-01T10:00:00.000Z");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to insert audit log: Audit insert failed");
  });

  it("sends interview invite with manual scheduling path", async () => {
    // Persistent single so the queue spans both profile reads:
    // 1) status read, 2) name/email read (must carry a truthy email).
    const profilesSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: { status: "pending" }, error: null })
      .mockResolvedValueOnce({ data: { name: "Test User", email: "test@example.com" }, error: null });
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({
              data: { user_id: "user-1", status: "pending", assigned_interviewer_id: "int-1" },
              error: null,
            }),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: profilesSingle,
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      interviewers: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({
              data: { scheduling_type: "manual", external_scheduling_url: null },
              error: null,
            }),
          })),
        })),
      }),
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: null })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const { sendInterviewInvite } = await import("./actions");
    const result = await sendInterviewInvite("app-1");
    expect(result.success).toBe(true);
    expect(dispatchAdminNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "application_interview_invite",
      }),
    );
  });

  it("returns validation error when interview invite is not allowed for status", async () => {
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({
              data: { user_id: "user-1", status: "rejected", assigned_interviewer_id: null },
              error: null,
            }),
          })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const { sendInterviewInvite } = await import("./actions");
    const result = await sendInterviewInvite("app-1");
    expect(result.success).toBe(false);
  });

  it("returns not found when interview invite application is missing", async () => {
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: null, error: null }),
          })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const { sendInterviewInvite } = await import("./actions");
    const result = await sendInterviewInvite("missing-app");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Application not found");
  });

  it("returns profile read errors when sending an interview invite", async () => {
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({
              data: { user_id: "user-1", status: "pending", assigned_interviewer_id: null },
              error: null,
            }),
          })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: null, error: { message: "Profile unavailable" } }),
          })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const { sendInterviewInvite } = await import("./actions");
    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to read profile: Profile unavailable");
  });

  it("returns rpc errors when no interviewer is assigned for an invite", async () => {
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({
              data: { user_id: "user-1", status: "pending", assigned_interviewer_id: null },
              error: null,
            }),
          })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: { status: "pending" }, error: null }),
          })),
        })),
      }),
    });
    mockServiceClient.rpc = vi.fn(() => Promise.resolve({ data: null, error: { message: "No eligible interviewer" } }));
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const { sendInterviewInvite } = await import("./actions");
    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to get next interviewer: No eligible interviewer");
  });

  it("sends invite with booking URL when no interviewer is available", async () => {
    const profilesSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: { status: "pending" }, error: null })
      .mockResolvedValueOnce({ data: { name: "Test User", email: "test@example.com" }, error: null });
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({
              data: { user_id: "user-1", status: "pending", assigned_interviewer_id: null },
              error: null,
            }),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: profilesSingle,
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: null })),
      }),
    });
    mockServiceClient.rpc = vi.fn(() => Promise.resolve({ data: null, error: null }));
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const { sendInterviewInvite } = await import("./actions");
    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(true);
    expect(dispatchAdminNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          bookingUrl: expect.stringContaining("/book/interview?applicationId=app-1"),
        }),
      }),
    );
  });

  it("uses an interviewer's external scheduling URL for invite notifications", async () => {
    const profilesSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: { status: "pending" }, error: null })
      .mockResolvedValueOnce({ data: { name: "Test User", email: "test@example.com" }, error: null });
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({
              data: { user_id: "user-1", status: "pending", assigned_interviewer_id: "int-1" },
              error: null,
            }),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: profilesSingle,
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      interviewers: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({
              data: { scheduling_type: "external", external_scheduling_url: "https://calendar.example/int-1" },
              error: null,
            }),
          })),
        })),
      }),
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: null })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const { sendInterviewInvite } = await import("./actions");
    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(true);
    expect(dispatchAdminNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          bookingUrl: "https://calendar.example/int-1",
        }),
      }),
    );
  });

  it("returns update errors when sending an interview invite", async () => {
    // The name/email read now happens before the status writes, so it must
    // return a truthy email; the application update then fails.
    const profilesSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: { status: "pending" }, error: null })
      .mockResolvedValueOnce({ data: { name: "Test User", email: "test@example.com" }, error: null });
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({
              data: { user_id: "user-1", status: "pending", assigned_interviewer_id: null },
              error: null,
            }),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: { message: "Application update failed" } })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: profilesSingle,
          })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const { sendInterviewInvite } = await import("./actions");
    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to update application: Application update failed");
  });

  it("returns profile update errors when sending an interview invite", async () => {
    // Application update succeeds, then the profile status update fails. The
    // name/email read must still return a truthy email so dispatch runs first.
    const profilesSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: { status: "pending" }, error: null })
      .mockResolvedValueOnce({ data: { name: "Test User", email: "test@example.com" }, error: null });
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({
              data: { user_id: "user-1", status: "pending", assigned_interviewer_id: "int-1" },
              error: null,
            }),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: profilesSingle,
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: { message: "Profile update failed" } })),
        })),
      }),
      interviewers: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: null, error: null }),
          })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const { sendInterviewInvite } = await import("./actions");
    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to update profile: Profile update failed");
  });

  it("returns audit log errors when sending an interview invite", async () => {
    // Both status updates succeed; the audit log insert fails. The name/email
    // read must return a truthy email so dispatch + updates run first.
    const profilesSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: { status: "pending" }, error: null })
      .mockResolvedValueOnce({ data: { name: "Test User", email: "test@example.com" }, error: null });
    const mockServiceClient = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({
              data: { user_id: "user-1", status: "pending", assigned_interviewer_id: "int-1" },
              error: null,
            }),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: profilesSingle,
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      interviewers: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: null, error: null }),
          })),
        })),
      }),
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: { message: "Audit insert failed" } })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    const { sendInterviewInvite } = await import("./actions");
    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to insert audit log: Audit insert failed");
  });
});
// NOTE: checkCapacity with CAMP_CAPACITY > 0 and approveApplication capacity-reached branches
// (lines 48-49, 262) require CAMP_CAPACITY env var to be set before module evaluation.
// These code paths cannot be tested without module re-evaluation since CAMP_CAPACITY is
// computed as a module-level constant at import time.

describe("approveApplication — branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns error when application not found", async () => {
    mockSingleApplication.mockResolvedValueOnce({ data: null, error: { message: "Not found" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await approveApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Application not found");
  });

  it("returns error when canApprove is blocked (agrees_to_principles=false)", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", agrees_to_principles: false, status: "interviewed" },
      error: null,
    });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await approveApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("not agreed to camp principles");
  });

  it("returns error when profileReadError occurs", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", agrees_to_principles: true, status: "interviewed" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: { message: "Profile fetch failed" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await approveApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Profile fetch failed");
  });

  it("returns error when application update fails (e1)", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", agrees_to_principles: true, status: "interviewed" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null });
    mockUpdateResult.mockResolvedValueOnce({ error: { message: "Application update failed" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await approveApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Application update failed");
  });

  it("completes successfully and calls syncSingleContact", async () => {
    const { syncSingleContact } = await import("@/app/(portal)/admin/contacts/actions");
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", agrees_to_principles: true, status: "interviewed" },
      error: null,
    });
    mockSingleAdmin
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { name: "Test User", email: "test@example.com" }, error: null });
    mockUpdateResult.mockResolvedValueOnce({ error: null });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await approveApplication("app-1");

    expect(result.success).toBe(true);
    expect(syncSingleContact).toHaveBeenCalledWith("user-1");
  });

  it("logs syncSingleContact error but still returns success", async () => {
    const { syncSingleContact } = await import("@/app/(portal)/admin/contacts/actions");
    const { logError } = await import("@/lib/errors/logger");
    vi.mocked(syncSingleContact).mockRejectedValueOnce(new Error("Sync failed"));
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", agrees_to_principles: true, status: "interviewed" },
      error: null,
    });
    mockSingleAdmin
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    mockUpdateResult.mockResolvedValueOnce({ error: null });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await approveApplication("app-1");

    expect(result.success).toBe(true);
    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "approveApplication.autoSyncContact" }),
    );
  });
});

describe("rejectApplication — branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns error when application not found", async () => {
    mockSingleApplication.mockResolvedValueOnce({ data: null, error: { message: "Not found" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await rejectApplication("app-1", "reason");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Application not found");
  });

  it("returns error when profileReadError occurs", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: { message: "Profile read error" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await rejectApplication("app-1", "reason");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Profile read error");
  });

  it("returns error when application update fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null });
    mockUpdateResult.mockResolvedValueOnce({ error: { message: "Reject update failed" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await rejectApplication("app-1", "reason");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Reject update failed");
  });

  it("completes successfully", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { name: "Test User", email: "test@example.com" }, error: null });
    mockUpdateResult.mockResolvedValueOnce({ error: null });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await rejectApplication("app-1", "Not a good fit");

    expect(result.success).toBe(true);
  });
});

describe("waitlistApplication — branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns error when profileReadError occurs", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: { message: "Profile read error" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await waitlistApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Profile read error");
  });

  it("completes successfully WITH reason (details includes reason)", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { name: "Test", email: "t@t.com" }, error: null });
    mockUpdateResult.mockResolvedValueOnce({ error: null });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await waitlistApplication("app-1", "Camp is full");

    expect(result.success).toBe(true);
  });

  it("completes successfully WITHOUT reason (details is empty object)", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    mockUpdateResult.mockResolvedValueOnce({ error: null });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await waitlistApplication("app-1");

    expect(result.success).toBe(true);
  });
});

describe("sendInterviewInvite — branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns error when application not found", async () => {
    mockSingleApplication.mockResolvedValueOnce({ data: null, error: { message: "Not found" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Application not found");
  });

  it("returns error when canSendInterviewInvite is blocked", async () => {
    // "interviewed" status cannot transition back to invite_sent
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "interviewed", assigned_interviewer_id: null },
      error: null,
    });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(false);
  });

  it("returns error when rpc get_next_interviewer fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "pending", assigned_interviewer_id: null },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null });
    const mc = createMockServiceClient();
    mc.rpc = vi.fn(() => Promise.resolve({ data: null, error: { message: "RPC failed" } }));
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("RPC failed");
  });

  it("uses external_scheduling_url when scheduling_type is external", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "pending", assigned_interviewer_id: null },
      error: null,
    });
    mockSingleAdmin
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { name: "Test", email: "t@t.com" }, error: null });
    mockUpdateResult.mockResolvedValue({ error: null });
    const mc = createMockServiceClient({
      interviewers: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(() =>
              Promise.resolve({
                data: { scheduling_type: "external", external_scheduling_url: "https://calendly.com/test" },
                error: null,
              }),
            ),
          })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(true);
  });

  it("sets isManualScheduling=true when scheduling_type is manual", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "pending", assigned_interviewer_id: null },
      error: null,
    });
    mockSingleAdmin
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { name: "Test", email: "t@t.com" }, error: null });
    mockUpdateResult.mockResolvedValue({ error: null });
    const mc = createMockServiceClient({
      interviewers: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(() =>
              Promise.resolve({
                data: { scheduling_type: "manual", external_scheduling_url: null },
                error: null,
              }),
            ),
          })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(true);
  });

  it("uses existing assigned_interviewer_id and skips rpc call", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "pending", assigned_interviewer_id: "existing-interviewer" },
      error: null,
    });
    mockSingleAdmin
      .mockResolvedValueOnce({ data: null, error: null }) // status read
      .mockResolvedValueOnce({ data: { name: "Test User", email: "test@example.com" }, error: null }); // name/email read
    mockUpdateResult.mockResolvedValue({ error: null });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(true);
    expect(mc.rpc).not.toHaveBeenCalled();
  });
});

describe("markInterviewComplete — branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns error when application not found", async () => {
    mockSingleApplication.mockResolvedValueOnce({ data: null, error: { message: "Not found" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await markInterviewComplete("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Application not found");
  });

  it("returns error when canMarkInterviewComplete is blocked", async () => {
    // "pending" cannot transition to "interviewed"
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "pending" },
      error: null,
    });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await markInterviewComplete("app-1");

    expect(result.success).toBe(false);
  });

  it("returns error when profileReadError occurs", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: { message: "Profile read error" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await markInterviewComplete("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Profile read error");
  });

  it("completes successfully", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null });
    mockUpdateResult.mockResolvedValueOnce({ error: null });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await markInterviewComplete("app-1");

    expect(result.success).toBe(true);
  });
});

describe("scheduleManualInterview — branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns error when application not found", async () => {
    mockSingleApplication.mockResolvedValueOnce({ data: null, error: { message: "Not found" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await scheduleManualInterview("app-1", "2024-06-01T10:00:00Z");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Application not found");
  });

  it("completes successfully", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null });
    mockUpdateResult.mockResolvedValueOnce({ error: null });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await scheduleManualInterview("app-1", "2024-06-01T10:00:00Z");

    expect(result.success).toBe(true);
  });

  it("logs analytics error but still returns success", async () => {
    const { track } = await import("@/lib/analytics");
    const { logError } = await import("@/lib/errors/logger");
    vi.mocked(track).mockImplementationOnce(() => {
      throw new Error("Analytics failed");
    });
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null });
    mockUpdateResult.mockResolvedValueOnce({ error: null });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await scheduleManualInterview("app-1", "2024-06-01T10:00:00Z");

    expect(result.success).toBe(true);
    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "scheduleManualInterview" }),
    );
  });
});

describe("assignInterviewer — additional branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns success immediately when assigning same interviewer (no-op)", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { assigned_interviewer_id: "interviewer-1", user_id: "user-1" },
      error: null,
    });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result.success).toBe(true);
    // no-op: update should never be called
    expect(mockUpdateResult).not.toHaveBeenCalled();
  });

  it("cancels bookings and reverts status when reassigning to different interviewer", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { assigned_interviewer_id: "old-interviewer", user_id: "user-1" },
      error: null,
    });
    mockUpdateResult.mockResolvedValue({ error: null });
    // Applicant profile read (name, email) must surface an email so the
    // re-invite dispatch succeeds before the cancel/revert runs.
    mockSingleAdmin.mockResolvedValue({
      data: { name: "Applicant Name", email: "applicant@example.com" },
      error: null,
    });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await assignInterviewer("app-1", "new-interviewer");

    expect(result.success).toBe(true);
  });

  it("returns error when cancelling existing bookings fails during reassignment", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { assigned_interviewer_id: "old-interviewer", user_id: "user-1" },
      error: null,
    });
    mockUpdateResult.mockResolvedValue({ error: null }); // initial assignment update succeeds
    // Applicant profile read must surface an email so the re-invite dispatch
    // succeeds and the cancel UPDATE is reached.
    mockSingleAdmin.mockResolvedValue({
      data: { name: "Applicant Name", email: "applicant@example.com" },
      error: null,
    });
    const mc = createMockServiceClient({
      interview_bookings: () => ({
        // The READ finds a confirmed booking…
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => Promise.resolve({ data: [{ id: "booking-1" }], error: null })),
          })),
        })),
        // …then the separate cancel UPDATE (no `.select()`) surfaces the error.
        update: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => Promise.resolve({ error: { message: "Cancel booking failed" } })),
          })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await assignInterviewer("app-1", "new-interviewer");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Cancel booking failed");
  });

  it("returns error when reverting application status fails after booking cancel", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { assigned_interviewer_id: "old-interviewer", user_id: "user-1" },
      error: null,
    });
    // Applicant profile read must surface an email so the re-invite dispatch
    // succeeds and the cancel + revert path is reached.
    mockSingleAdmin.mockResolvedValue({
      data: { name: "Applicant Name", email: "applicant@example.com" },
      error: null,
    });
    let updateCount = 0;
    const mc = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockSingleApplication })) })),
        update: vi.fn(() => ({
          eq: vi.fn(() => {
            updateCount++;
            // First update (assign interviewer) succeeds, second (revert status) fails
            return Promise.resolve(
              updateCount === 1 ? { error: null } : { error: { message: "Revert status failed" } },
            );
          }),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await assignInterviewer("app-1", "new-interviewer");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Revert status failed");
  });

  it("skips profile status update when user_id is null on application", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { assigned_interviewer_id: "old-interviewer", user_id: null },
      error: null,
    });
    mockUpdateResult.mockResolvedValue({ error: null });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await assignInterviewer("app-1", "new-interviewer");

    expect(result.success).toBe(true);
  });

  it("does not revert status when reassigning an applicant with no confirmed booking", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { assigned_interviewer_id: "old-interviewer", user_id: "user-1" },
      error: null,
    });
    const appUpdateEq = vi.fn(() => Promise.resolve({ error: null }));
    const profileUpdateEq = vi.fn(() => Promise.resolve({ error: null }));
    const mc = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockSingleApplication })) })),
        update: vi.fn(() => ({ eq: appUpdateEq })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(() => Promise.resolve({ data: null, error: null })),
          })),
        })),
        update: vi.fn(() => ({ eq: profileUpdateEq })),
      }),
      // The READ returns no confirmed bookings: nothing booked to unwind, so
      // the cancel/revert/dispatch path is skipped entirely.
      interview_bookings: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => Promise.resolve({ data: [], error: null })),
          })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await assignInterviewer("app-1", "new-interviewer");

    expect(result.success).toBe(true);
    // Only the initial assignment update runs; the revert block is skipped.
    expect(appUpdateEq).toHaveBeenCalledTimes(1);
    expect(profileUpdateEq).not.toHaveBeenCalled();
  });

  it("does not cancel or revert when the re-invite email fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { assigned_interviewer_id: "old-interviewer", user_id: "user-1" },
      error: null,
    });
    // Re-invite dispatch rejects: the cancel + revert must NEVER run so the
    // applicant is never left invite_sent/un-booked without an email.
    vi.mocked(dispatchAdminNotification).mockRejectedValueOnce(new Error("Email send failed"));
    const appUpdateEq = vi.fn(() => Promise.resolve({ error: null }));
    const profileUpdateEq = vi.fn(() => Promise.resolve({ error: null }));
    const bookingCancelEqStatus = vi.fn(() => Promise.resolve({ error: null }));
    const mc = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockSingleApplication })) })),
        update: vi.fn(() => ({ eq: appUpdateEq })),
      }),
      // Applicant profile read returns an email so dispatch is attempted (and rejects).
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(() =>
              Promise.resolve({ data: { name: "Applicant Name", email: "applicant@example.com" }, error: null }),
            ),
          })),
        })),
        update: vi.fn(() => ({ eq: profileUpdateEq })),
      }),
      interview_bookings: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => Promise.resolve({ data: [{ id: "booking-1" }], error: null })),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: bookingCancelEqStatus,
          })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await assignInterviewer("app-1", "new-interviewer");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Email send failed");
    // Nothing was persisted: the interviewer assignment is deferred until after a
    // successful re-invite, so a failed email leaves everything unchanged + retryable.
    expect(appUpdateEq).not.toHaveBeenCalled();
    expect(bookingCancelEqStatus).not.toHaveBeenCalled();
    expect(profileUpdateEq).not.toHaveBeenCalled();
  });

  it("throws and does not cancel or revert when the applicant has no email on file", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { assigned_interviewer_id: "old-interviewer", user_id: "user-1" },
      error: null,
    });
    const appUpdateEq = vi.fn(() => Promise.resolve({ error: null }));
    const profileUpdateEq = vi.fn(() => Promise.resolve({ error: null }));
    const bookingCancelEqStatus = vi.fn(() => Promise.resolve({ error: null }));
    const mc = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockSingleApplication })) })),
        update: vi.fn(() => ({ eq: appUpdateEq })),
      }),
      // Applicant profile has no email → the re-invite cannot be sent.
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(() => Promise.resolve({ data: { name: "Applicant Name", email: null }, error: null })),
          })),
        })),
        update: vi.fn(() => ({ eq: profileUpdateEq })),
      }),
      interview_bookings: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => Promise.resolve({ data: [{ id: "booking-1" }], error: null })),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: bookingCancelEqStatus,
          })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await assignInterviewer("app-1", "new-interviewer");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Applicant has no email on file");
    // No dispatch, no cancel, no revert.
    expect(dispatchAdminNotification).not.toHaveBeenCalled();
    expect(bookingCancelEqStatus).not.toHaveBeenCalled();
    expect(profileUpdateEq).not.toHaveBeenCalled();
  });
});

describe("approveApplication — capacity and error paths", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error when profile update (e2) fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", agrees_to_principles: true, status: "interviewed" },
      error: null,
    });
    mockUpdateResult.mockResolvedValueOnce({ error: null }); // e1 application ok
    const mc = createMockServiceClient({
      profiles: () => ({
        select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockSingleAdmin })) })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: { message: "Profile update failed" } })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await approveApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Profile update failed");
  });

  it("returns error when member_camp_years upsert (e3) fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", agrees_to_principles: true, status: "interviewed" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null });
    mockUpdateResult.mockResolvedValue({ error: null });
    const mc = createMockServiceClient({
      member_camp_years: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
            })),
          })),
        })),
        upsert: vi.fn(() => Promise.resolve({ error: { message: "Upsert failed" } })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await approveApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Upsert failed");
  });

  it("returns error when audit log (e4) insert fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", agrees_to_principles: true, status: "interviewed" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null });
    mockUpdateResult.mockResolvedValue({ error: null });
    const mc = createMockServiceClient({
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: { message: "Audit insert failed" } })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await approveApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Audit insert failed");
  });
});

describe("rejectApplication — e2/e3 error paths", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error when profile update (e2) fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null }); // profile read before e1
    mockUpdateResult.mockResolvedValueOnce({ error: null }); // e1 application ok
    const mc = createMockServiceClient({
      profiles: () => ({
        select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockSingleAdmin })) })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: { message: "Profile reject failed" } })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await rejectApplication("app-1", "reason");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Profile reject failed");
  });

  it("returns error when audit log (e3) insert fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null });
    mockUpdateResult.mockResolvedValue({ error: null });
    const mc = createMockServiceClient({
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: { message: "Audit reject failed" } })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await rejectApplication("app-1", "reason");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Audit reject failed");
  });
});

describe("waitlistApplication — additional branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error when application not found", async () => {
    mockSingleApplication.mockResolvedValueOnce({ data: null, error: { message: "Not found" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await waitlistApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Application not found");
  });

  it("returns error when application update (e1) fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({ data: { user_id: "user-1", status: "invite_sent" }, error: null });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null });
    mockUpdateResult.mockResolvedValueOnce({ error: { message: "Waitlist update failed" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await waitlistApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Waitlist update failed");
  });

  it("returns error when profile update (e2) fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({ data: { user_id: "user-1", status: "invite_sent" }, error: null });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null }); // profile read before e1
    mockUpdateResult.mockResolvedValueOnce({ error: null }); // e1 application ok
    const mc = createMockServiceClient({
      profiles: () => ({
        select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockSingleAdmin })) })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: { message: "Waitlist profile failed" } })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await waitlistApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Waitlist profile failed");
  });

  it("returns error when audit log (e3) insert fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({ data: { user_id: "user-1", status: "invite_sent" }, error: null });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null });
    mockUpdateResult.mockResolvedValue({ error: null });
    const mc = createMockServiceClient({
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: { message: "Waitlist audit failed" } })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await waitlistApplication("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Waitlist audit failed");
  });
});

describe("markInterviewComplete — error paths", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error when application update (e1) fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "interview_scheduled" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null });
    mockUpdateResult.mockResolvedValueOnce({ error: { message: "Complete update failed" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await markInterviewComplete("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Complete update failed");
  });

  it("returns error when profile update (e2) fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "interview_scheduled" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null }); // profile read before e1
    mockUpdateResult.mockResolvedValueOnce({ error: null }); // e1 application ok
    const mc = createMockServiceClient({
      profiles: () => ({
        select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockSingleAdmin })) })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: { message: "Complete profile failed" } })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await markInterviewComplete("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Complete profile failed");
  });

  it("returns error when audit log (e3) insert fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "interview_scheduled" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null });
    mockUpdateResult.mockResolvedValue({ error: null });
    const mc = createMockServiceClient({
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: { message: "Complete audit failed" } })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await markInterviewComplete("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Complete audit failed");
  });
});

describe("scheduleManualInterview — error paths", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error when profile read fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: { message: "Profile read failed" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await scheduleManualInterview("app-1", "2025-05-01T10:00:00Z");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Profile read failed");
  });

  it("returns error when application update (e1) fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null });
    mockUpdateResult.mockResolvedValueOnce({ error: { message: "Schedule update failed" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await scheduleManualInterview("app-1", "2025-05-01T10:00:00Z");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Schedule update failed");
  });

  it("returns error when profile update (e2) fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null }); // profile read before e1
    mockUpdateResult.mockResolvedValueOnce({ error: null }); // e1 application ok
    const mc = createMockServiceClient({
      profiles: () => ({
        select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockSingleAdmin })) })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: { message: "Schedule profile failed" } })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await scheduleManualInterview("app-1", "2025-05-01T10:00:00Z");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Schedule profile failed");
  });

  it("returns error when audit log (e3) insert fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: null });
    mockUpdateResult.mockResolvedValue({ error: null });
    const mc = createMockServiceClient({
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: { message: "Schedule audit failed" } })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await scheduleManualInterview("app-1", "2025-05-01T10:00:00Z");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Schedule audit failed");
  });
});

describe("addInterviewNote — null admin name branch", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses 'Unknown' when admin profile name is null", async () => {
    const { getProfileById } = await import("@/lib/queries");
    vi.mocked(getProfileById).mockResolvedValueOnce({ data: { id: "admin-1", name: null }, error: null } as never);
    mockSingleApplication.mockResolvedValueOnce({
      data: { interviewer_notes: [] },
      error: null,
    });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await addInterviewNote("app-1", "Great interview");

    expect(result.success).toBe(true);
  });

  it("returns error when audit log insert fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { interviewer_notes: [] },
      error: null,
    });
    const mc = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockSingleApplication })) })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: { message: "Note audit failed" } })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await addInterviewNote("app-1", "note");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Note audit failed");
  });
});

describe("sendInterviewInvite — additional error paths", () => {
  beforeEach(() => vi.clearAllMocks());

  it("proceeds with null interviewerId when RPC returns null", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "pending", assigned_interviewer_id: null },
      error: null,
    });
    mockSingleAdmin
      .mockResolvedValueOnce({ data: null, error: null }) // status read
      .mockResolvedValueOnce({ data: { name: "Test User", email: "test@example.com" }, error: null }); // name/email read
    mockUpdateResult.mockResolvedValue({ error: null });
    const mc = createMockServiceClient();
    // Override rpc to return null interviewer
    (mc as unknown as { rpc: ReturnType<typeof vi.fn> }).rpc = vi.fn(() =>
      Promise.resolve({ data: null, error: null }),
    );
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(true);
  });

  it("returns error when application update (e1) fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "pending", assigned_interviewer_id: null },
      error: null,
    });
    mockSingleAdmin
      .mockResolvedValueOnce({ data: null, error: null }) // status read
      .mockResolvedValueOnce({ data: { name: "Test User", email: "test@example.com" }, error: null }); // name/email read
    mockUpdateResult.mockResolvedValueOnce({ error: { message: "Invite e1 failed" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Invite e1 failed");
  });

  it("returns error when profile update (e2) fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "pending", assigned_interviewer_id: null },
      error: null,
    });
    mockSingleAdmin
      .mockResolvedValueOnce({ data: null, error: null }) // status read
      .mockResolvedValueOnce({ data: { name: "Test User", email: "test@example.com" }, error: null }); // name/email read
    mockUpdateResult.mockResolvedValueOnce({ error: null });
    const mc = createMockServiceClient({
      profiles: () => ({
        select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockSingleAdmin })) })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: { message: "Invite e2 failed" } })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Invite e2 failed");
  });

  it("returns error when audit log (e3) insert fails", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "pending", assigned_interviewer_id: null },
      error: null,
    });
    mockSingleAdmin
      .mockResolvedValueOnce({ data: null, error: null }) // status read
      .mockResolvedValueOnce({ data: { name: "Test User", email: "test@example.com" }, error: null }); // name/email read
    mockUpdateResult.mockResolvedValue({ error: null });
    const mc = createMockServiceClient({
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: { message: "Invite e3 failed" } })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Invite e3 failed");
  });

  it("does not mark invite_sent when the invite email fails", async () => {
    // dispatchAdminNotification now throws when the applicant invite email
    // fails. The action must surface the failure WITHOUT writing invite_sent to
    // the application or profile (the writes happen after a successful dispatch).
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "pending", assigned_interviewer_id: null },
      error: null,
    });
    mockSingleAdmin
      .mockResolvedValueOnce({ data: { status: "pending" }, error: null }) // status read
      .mockResolvedValueOnce({ data: { name: "Test User", email: "test@example.com" }, error: null }); // name/email read
    mockUpdateResult.mockResolvedValue({ error: null });
    vi.mocked(dispatchAdminNotification).mockRejectedValueOnce(new Error("Interview invite email failed"));

    const appUpdateEq = vi.fn(() => Promise.resolve({ error: null }));
    const profileUpdateEq = vi.fn(() => Promise.resolve({ error: null }));
    const auditInsert = vi.fn(() => Promise.resolve({ error: null }));
    const mc = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockSingleApplication,
          })),
        })),
        update: vi.fn(() => ({ eq: appUpdateEq })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockSingleAdmin })) })),
        update: vi.fn(() => ({ eq: profileUpdateEq })),
      }),
      application_audit_logs: () => ({
        insert: auditInsert,
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Interview invite email failed");
    // Status writes + audit must NOT run on a failed send.
    expect(appUpdateEq).not.toHaveBeenCalled();
    expect(profileUpdateEq).not.toHaveBeenCalled();
    expect(auditInsert).not.toHaveBeenCalled();
  });
});

// =============================================================================
// Branch coverage: remaining uncovered ?? and if branches
// =============================================================================

describe("rejectApplication — null profile fetch (profile?.name ?? null, profile?.email ?? null)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("handles null profile on name/email fetch — fires ?? null right sides (L436, L437)", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "invite_sent" },
      error: null,
    });
    mockSingleAdmin
      .mockResolvedValueOnce({ data: null, error: null }) // status check
      .mockResolvedValueOnce({ data: null, error: null }); // name/email fetch → profile?.name ?? null fires
    mockUpdateResult.mockResolvedValue({ error: null });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await rejectApplication("app-1", "No fit");

    expect(result.success).toBe(true);
    const { dispatchAdminNotification } = await import("@/lib/notifications/dispatcher");
    expect(dispatchAdminNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "application_rejected",
        payload: expect.objectContaining({ profileName: null, profileEmail: null }),
      }),
    );
  });
});

describe("assignInterviewer — fetchError path (if (fetchError) true side, L550)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error when initial application fetch fails", async () => {
    const mc = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(() => Promise.resolve({ data: null, error: { message: "Fetch failed" } })),
            order: vi.fn(() => Promise.resolve({ data: [], error: null })),
          })),
        })),
        update: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ error: null })) })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Fetch failed");
  });
});

describe("assignInterviewer — notification paths (L632, L657, L660, L661)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("enters if(interviewerId) block and handles interviewerProfile with no email (L660 false side)", async () => {
    let applicationSelectCount = 0;
    const mc = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(() => {
              applicationSelectCount++;
              if (applicationSelectCount === 1) {
                return Promise.resolve({ data: { assigned_interviewer_id: null, user_id: "user-1" }, error: null });
              }
              return Promise.resolve({ data: { profile: null }, error: null });
            }),
          })),
        })),
        update: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ error: null })) })),
      }),
      interviewers: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(() => Promise.resolve({ data: { user_id: "interviewer-user-1" }, error: null })),
          })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(() => Promise.resolve({ data: { name: null, email: null }, error: null })),
          })),
        })),
        update: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ error: null })) })),
      }),
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: null })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result.success).toBe(true);
    const { dispatchAdminNotification } = await import("@/lib/notifications/dispatcher");
    expect(dispatchAdminNotification).not.toHaveBeenCalled();
  });

  it("sends notification with fallback 'Interviewer' when interviewerProfile has email but no name (L661 right side)", async () => {
    let applicationSelectCount = 0;
    const mc = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(() => {
              applicationSelectCount++;
              if (applicationSelectCount === 1) {
                return Promise.resolve({ data: { assigned_interviewer_id: null, user_id: "user-1" }, error: null });
              }
              return Promise.resolve({ data: { profile: null }, error: null });
            }),
          })),
        })),
        update: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ error: null })) })),
      }),
      interviewers: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(() => Promise.resolve({ data: { user_id: "interviewer-user-1" }, error: null })),
          })),
        })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(() =>
              Promise.resolve({ data: { name: null, email: "interviewer@example.com" }, error: null }),
            ),
          })),
        })),
        update: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ error: null })) })),
      }),
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: null })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await assignInterviewer("app-1", "interviewer-1");

    expect(result.success).toBe(true);
    const { dispatchAdminNotification } = await import("@/lib/notifications/dispatcher");
    expect(dispatchAdminNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "interviewer_assigned",
        payload: expect.objectContaining({ interviewerFirstName: "Interviewer" }),
      }),
    );
  });
});

describe("addRedFlag — audit log error path (if (auditError) true side, L784)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error when audit log insert fails", async () => {
    const mc = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(() => Promise.resolve({ data: { interview_red_flags: [] }, error: null })),
          })),
        })),
        update: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ error: null })) })),
      }),
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: { message: "Audit log insert failed" } })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await addRedFlag("app-1", "Concerning behavior");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Audit log insert failed");
  });
});

describe("sendInterviewInvite — profileReadError path (if (profileReadError) true side, L150)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error when the profile status read fails during invite", async () => {
    // The status read (`select("status")`) is the FIRST profile read; its
    // failure still surfaces as "Failed to read profile: ..." (unchanged path),
    // short-circuiting before the name/email read + no-email guard.
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "pending", assigned_interviewer_id: null },
      error: null,
    });
    mockSingleAdmin.mockResolvedValueOnce({ data: null, error: { message: "Profile read error" } });
    const mc = createMockServiceClient();
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to read profile: Profile read error");
  });

  it("returns the no-email guard error when the applicant has no email on file", async () => {
    // status read succeeds, then the name/email read returns a profile with no
    // email — the new guard rejects the invite before any status writes.
    mockSingleApplication.mockResolvedValueOnce({
      data: { user_id: "user-1", status: "pending", assigned_interviewer_id: null },
      error: null,
    });
    mockSingleAdmin
      .mockResolvedValueOnce({ data: { status: "pending" }, error: null }) // status read
      .mockResolvedValueOnce({ data: { name: "Test User", email: null }, error: null }); // name/email read (no email)
    mockUpdateResult.mockResolvedValue({ error: null });
    const appUpdateEq = vi.fn(() => Promise.resolve({ error: null }));
    const profileUpdateEq = vi.fn(() => Promise.resolve({ error: null }));
    const mc = createMockServiceClient({
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockSingleApplication,
          })),
        })),
        update: vi.fn(() => ({ eq: appUpdateEq })),
      }),
      profiles: () => ({
        select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockSingleAdmin })) })),
        update: vi.fn(() => ({ eq: profileUpdateEq })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await sendInterviewInvite("app-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Applicant has no email on file");
    // Guard fires before any status writes and before dispatch.
    expect(appUpdateEq).not.toHaveBeenCalled();
    expect(profileUpdateEq).not.toHaveBeenCalled();
    expect(dispatchAdminNotification).not.toHaveBeenCalled();
  });
});

// =============================================================================
// assignInterviewer — profile revert error (branch 79 side 0)
// Triggered when previousInterviewerId && interviewerId differ, causing
// booking cancellation + profile status revert; revert fails with an error.
// =============================================================================

describe("assignInterviewer — profile revert error branch", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error when profile status revert fails after interviewer change", async () => {
    const mockServiceClient = createMockServiceClient({
      // Application fetch returns previous interviewer + user_id so revert path runs
      applications: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(() =>
              Promise.resolve({
                data: { assigned_interviewer_id: "old-interviewer-1", user_id: "user-99" },
                error: null,
              }),
            ),
          })),
        })),
        // Both update calls (assign + revert) succeed; the profile update will fail
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      }),
      // Profile update returns an error to exercise the revert-failure branch.
      // The applicant profile READ must surface an email so the re-invite
      // dispatch succeeds and the cancel + revert path is reached.
      profiles: () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(() =>
              Promise.resolve({ data: { name: "Applicant Name", email: "applicant@example.com" }, error: null }),
            ),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: { message: "Profile revert failed" } })),
        })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mockServiceClient as never);

    // Pass a *different* interviewer so previousInterviewerId !== interviewerId
    const result = await assignInterviewer("app-1", "new-interviewer-2");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to revert profile status");
  });

  it("returns error when audit log insert fails (line 632 branch 83 arm 0)", async () => {
    mockSingleApplication.mockResolvedValueOnce({
      data: { assigned_interviewer_id: null, user_id: "user-1" },
      error: null,
    });
    mockUpdateResult.mockResolvedValue({ error: null });
    const mc = createMockServiceClient({
      application_audit_logs: () => ({
        insert: vi.fn(() => Promise.resolve({ error: { message: "Audit log write failed" } })),
      }),
    });
    vi.mocked(createServiceClient).mockReturnValueOnce(mc as never);

    const result = await assignInterviewer("app-1", "new-interviewer");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Audit log write failed");
  });
});

vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosAdmin: async () => {
    const { requireAuth } = await import("@/lib/errors/helpers");
    const { buildApplicationsDomain } = await import("@/lib/playaos/domains/applications");
    const user = await requireAuth();
    return {
      applications: buildApplicationsDomain(() => {
        throw new Error("Unexpected API call");
      }, "legacy"),
      session: { getCurrentMember: async () => ({ id: user.id }) },
    };
  },
}));
