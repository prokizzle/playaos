/**
 * Isolated test for CAMP_CAPACITY > 0 branches.
 * The cap is read at call time by the facade's `getCampCapacity()`, but this
 * file still sets the env var before the dynamic import so module-level reads
 * elsewhere (and the `legacy` half) see it too.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Set CAMP_CAPACITY before any module loads
vi.stubEnv("CAMP_CAPACITY", "3");

// Mocks — must use vi.doMock (not hoisted) before dynamic import
vi.doMock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_cache: <T>(fn: () => T) => fn }));
vi.doMock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
vi.doMock("@/lib/email/client", () => ({ sendEmail: vi.fn(() => Promise.resolve()) }));
vi.doMock("@/lib/email/templates/application-status", () => ({ ApplicationStatusEmail: vi.fn() }));
vi.doMock("@/lib/email/templates/interviewer-assigned", () => ({ InterviewerAssignedEmail: vi.fn() }));
vi.doMock("@/lib/cache", () => ({
  invalidate: { adminApplications: vi.fn(), adminProfiles: vi.fn() },
}));
vi.doMock("@/lib/queries", () => ({
  getProfileById: vi.fn(() => Promise.resolve({ data: { id: "admin-1", name: "Admin" }, error: null })),
}));
vi.doMock("@/lib/notifications/push", () => ({ sendPush: vi.fn(), pushNoop: vi.fn() }));
vi.doMock("@/lib/analytics", () => ({
  EVENTS: {
    APPLICATION_APPROVED: "Application Approved",
    INTERVIEW_INVITE_SENT: "Interview Invite Sent",
    APPLICATION_REJECTED: "Application Rejected",
    APPLICATION_WAITLISTED: "Application Waitlisted",
    INTERVIEW_COMPLETED: "Interview Completed",
    INTERVIEWER_ASSIGNED: "Interviewer Assigned",
    RED_FLAG_ADDED: "Red Flag Added",
    INTERVIEW_NOTE_ADDED: "Interview Note Added",
  },
  track: vi.fn(),
}));
vi.doMock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn(), logInfo: vi.fn() }));
vi.doMock("@/lib/notifications/dispatcher", () => ({ dispatchAdminNotification: vi.fn(() => Promise.resolve()) }));
vi.doMock("@/app/(portal)/admin/contacts/actions", () => ({ syncSingleContact: vi.fn() }));
// checkCapacity reads through the facade, which needs the acting member token.
vi.doMock("@/lib/playaos/token", () => ({ getMemberToken: vi.fn().mockResolvedValue("test-token") }));

const mockCountQuery = vi.fn();
const mockSingleApp = vi.fn();
const mockServiceClient = vi.fn();

vi.doMock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) },
      from: vi.fn((table: string) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({ single: vi.fn(() => Promise.resolve({ data: { role: "admin" }, error: null })) })),
            })),
            update: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ error: null })) })),
          };
        }
        return {};
      }),
    }),
  ),
  createServiceClient: mockServiceClient,
}));

vi.doMock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "admin-1" }),
  unwrap: vi.fn((r: { data: unknown; error: unknown }, name: string) => {
    if (r.error) throw new Error((r.error as { message: string }).message);
    if (r.data === null) throw new Error(`${name} not found`);
    return r.data;
  }),
  unwrapMutation: vi.fn((r: { error: unknown }) => {
    if (r.error) throw new Error((r.error as { message: string }).message);
  }),
}));

// Build the mock service client such that any "select with head:true" returns the count
function makeCountableServiceClient(_approvedCount: number | null, _countError: unknown = null) {
  let _fromCallCount = 0;
  return {
    from: vi.fn((table: string) => {
      _fromCallCount++;
      // approveApplication now pre-reads member_camp_years before upserting to
      // avoid clobbering existing member-set values. Default: no row present.
      if (table === "member_camp_years") {
        return {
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
      // The count query: .from("applications").select("*", {count:"exact",head:true}).eq(...).eq(...)
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => mockCountQuery()),
            single: mockSingleApp,
          })),
        })),
        update: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ error: null })) })),
        insert: vi.fn(() => Promise.resolve({ error: null })),
        upsert: vi.fn(() => Promise.resolve({ error: null })),
      };
    }),
    rpc: vi.fn(() => Promise.resolve({ data: null, error: null })),
    auth: { admin: { getUserById: vi.fn() } },
  };
}

let checkCapacity: typeof import("./actions")["checkCapacity"];
let approveApplication: typeof import("./actions")["approveApplication"];

beforeAll(async () => {
  const mod = await import("./actions");
  checkCapacity = mod.checkCapacity;
  approveApplication = mod.approveApplication;
});

describe("checkCapacity — CAMP_CAPACITY=3 (B4 arm1: capacity > 0)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCountQuery.mockResolvedValue({ count: 1, data: null, error: null });
    mockServiceClient.mockReturnValue(makeCountableServiceClient(1));
  });

  it("returns not at capacity when approved count < CAMP_CAPACITY (B4 arm1: CAMP_CAPACITY > 0 path)", async () => {
    const result = await checkCapacity();
    expect(result.limit).toBe(3);
    expect(result.atCapacity).toBe(false);
    expect(result.current).toBe(1);
  });

  it("returns at capacity when approved count >= CAMP_CAPACITY", async () => {
    mockCountQuery.mockResolvedValue({ count: 3, data: null, error: null });
    mockServiceClient.mockReturnValue(makeCountableServiceClient(3));
    const result = await checkCapacity();
    expect(result.atCapacity).toBe(true);
    expect(result.current).toBe(3);
  });

  it("uses 0 fallback when count is null (approved-count || 0 branch)", async () => {
    mockCountQuery.mockResolvedValue({ count: null, data: null, error: null });
    mockServiceClient.mockReturnValue(makeCountableServiceClient(null));
    const result = await checkCapacity();
    expect(result.current).toBe(0);
    expect(result.atCapacity).toBe(false);
  });
});

describe("approveApplication — CAMP_CAPACITY=3 capacity guard (B42 arm0)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns error when camp is at capacity (B42 arm0: CAMP_CAPACITY > 0 path, B45 arm0: count >= limit)", async () => {
    // Application is in "interviewed" state (can be approved)
    mockSingleApp.mockResolvedValue({
      data: { user_id: "user-1", agrees_to_principles: true, status: "interviewed" },
      error: null,
    });
    // Approved count is at capacity (3/3)
    mockCountQuery.mockResolvedValue({ count: 3, data: null, error: null });

    mockServiceClient.mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "applications") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: mockSingleApp,
                eq: vi.fn(() => mockCountQuery()),
              })),
            })),
            update: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ error: null })) })),
          };
        }
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn(() => Promise.resolve({ data: { status: "interviewed", role: "member" }, error: null })),
              })),
            })),
            update: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ error: null })) })),
          };
        }
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({ single: vi.fn(() => Promise.resolve({ data: null, error: null })) })),
          })),
          insert: vi.fn(() => Promise.resolve({ error: null })),
          upsert: vi.fn(() => Promise.resolve({ error: null })),
        };
      }),
      rpc: vi.fn(() => Promise.resolve({ data: null, error: null })),
    });

    const result = await approveApplication("app-1");
    // Should fail due to capacity
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("capacity");
    }
  });
});

describe("approveApplication — capacity countError and null-count paths", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function makeFullApprovalServiceClient(countResult: { count: number | null; error: unknown }) {
    const profileSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: { status: "interviewed" }, error: null }) // status check
      .mockResolvedValueOnce({ data: { name: "Alice", email: "alice@test.com" }, error: null }); // name/email

    return {
      from: vi.fn((table: string) => {
        if (table === "applications") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: mockSingleApp,
                eq: vi.fn(() => Promise.resolve(countResult)),
              })),
            })),
            update: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ error: null })) })),
          };
        }
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({ single: profileSingle })),
            })),
            update: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ error: null })) })),
          };
        }
        if (table === "member_camp_years") {
          // approveApplication pre-reads mcy before upsert to avoid clobbering
          // existing member-set values.
          return {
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
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({ single: vi.fn(() => Promise.resolve({ data: null, error: null })) })),
          })),
          insert: vi.fn(() => Promise.resolve({ error: null })),
          upsert: vi.fn(() => Promise.resolve({ error: null })),
        };
      }),
      rpc: vi.fn(() => Promise.resolve({ data: null, error: null })),
      auth: { admin: { getUserById: vi.fn() } },
    };
  }

  it("returns error when count query errors in approveApplication (B43 arm1: countError truthy)", async () => {
    mockSingleApp.mockResolvedValue({
      data: { user_id: "user-1", agrees_to_principles: true, status: "interviewed" },
      error: null,
    });
    mockServiceClient.mockReturnValue(
      makeFullApprovalServiceClient({ count: null, error: { message: "DB count error" } }),
    );

    const result = await approveApplication("app-1");
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("capacity");
    }
  });

  it("succeeds when count is null (B44 arm1: count??0 right arm, B45 arm1: approvedCount<CAMP_CAPACITY)", async () => {
    mockSingleApp.mockResolvedValue({
      data: { user_id: "user-1", agrees_to_principles: true, status: "interviewed" },
      error: null,
    });
    mockServiceClient.mockReturnValue(makeFullApprovalServiceClient({ count: null, error: null }));

    const result = await approveApplication("app-1");
    expect(result.success).toBe(true);
  });
});

afterAll(() => {
  vi.unstubAllEnvs();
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
