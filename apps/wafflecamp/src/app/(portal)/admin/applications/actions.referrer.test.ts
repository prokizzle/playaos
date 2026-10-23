import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: <T>(fn: () => T) => fn,
}));

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: {
    adminApplications: vi.fn(),
    adminProfiles: vi.fn(),
  },
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

const mockRequireAuth = vi.fn().mockResolvedValue({ id: "admin-1" });
vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
}));

// Both actions gate on requireAdminProfile before touching the mocked query chain.
const mockRequireAdminProfile = vi.fn().mockResolvedValue({ id: "admin-1", role: "admin", status: "active" });
vi.mock("@/lib/queries/profiles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/queries/profiles")>()),
  requireAdminProfile: (...args: unknown[]) => mockRequireAdminProfile(...args),
}));

const mockFrom = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({ from: mockFrom })),
  createClient: vi.fn(),
}));

import { invalidate } from "@/lib/cache";

import { searchApplicationReferrers, updateApplicationReferrer } from "./actions";

describe("searchApplicationReferrers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({ id: "admin-1" });
    mockRequireAdminProfile.mockResolvedValue({ id: "admin-1", role: "admin", status: "active" });
  });

  it("returns empty when query is too short", async () => {
    expect(await searchApplicationReferrers("a")).toEqual([]);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("maps matching profiles to display options and excludes applicant", async () => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      ilike: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      neq: vi.fn().mockResolvedValue({
        data: [
          { id: "member-1", name: "Alice" },
          { id: "member-2", name: null },
        ],
        error: null,
      }),
    };
    mockFrom.mockReturnValue(chain);

    const results = await searchApplicationReferrers("al", "applicant-1");

    expect(mockFrom).toHaveBeenCalledWith("profiles");
    expect(chain.neq).toHaveBeenCalledWith("id", "applicant-1");
    expect(results).toEqual([
      { id: "member-1", displayName: "Alice" },
      { id: "member-2", displayName: "Unknown" },
    ]);
  });
});

describe("updateApplicationReferrer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({ id: "admin-1" });
    mockRequireAdminProfile.mockResolvedValue({ id: "admin-1", role: "admin", status: "active" });
  });

  it("updates referred_by_user_id and invalidates cache", async () => {
    const profileUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const profileUpdate = vi.fn(() => ({ eq: profileUpdateEq }));
    mockFrom.mockImplementation((table: string) => {
      if (table === "applications") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: { id: "app-1", user_id: "applicant-1", referred_by_user_id: null },
                error: null,
              }),
            })),
          })),
          update: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({ error: null }),
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              // restrictToEligibleReferrers(): .in("role", …)
              in: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: { id: "member-1" }, error: null }),
              })),
            })),
          })),
          update: profileUpdate,
        };
      }
      return {};
    });

    const result = await updateApplicationReferrer("app-1", "member-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(profileUpdate).toHaveBeenCalledWith({ referred_by_user_id: "member-1" });
    expect(profileUpdateEq).toHaveBeenCalledWith("id", "applicant-1");
    expect(invalidate.adminApplications).toHaveBeenCalled();
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("rejects self-referral", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "applications") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: { id: "app-1", user_id: "applicant-1", referred_by_user_id: null },
                error: null,
              }),
            })),
          })),
        };
      }
      return {};
    });

    const result = await updateApplicationReferrer("app-1", "applicant-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("cannot refer themselves");
  });

  it("no-ops when referrer is unchanged", async () => {
    const update = vi.fn();
    mockFrom.mockImplementation((table: string) => {
      if (table === "applications") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: { id: "app-1", user_id: "applicant-1", referred_by_user_id: "member-1" },
                error: null,
              }),
            })),
          })),
          update,
        };
      }
      return {};
    });

    const result = await updateApplicationReferrer("app-1", "member-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(update).not.toHaveBeenCalled();
  });

  it("clears referrer when null is passed", async () => {
    const appUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const appUpdate = vi.fn(() => ({ eq: appUpdateEq }));
    const profileUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const profileUpdate = vi.fn(() => ({ eq: profileUpdateEq }));
    mockFrom.mockImplementation((table: string) => {
      if (table === "applications") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: { id: "app-1", user_id: "applicant-1", referred_by_user_id: "member-1" },
                error: null,
              }),
            })),
          })),
          update: appUpdate,
        };
      }
      if (table === "profiles") {
        return {
          update: profileUpdate,
        };
      }
      return {};
    });

    const result = await updateApplicationReferrer("app-1", null);

    expect(result).toEqual({ success: true, data: undefined });
    expect(appUpdate).toHaveBeenCalledWith({ referred_by_user_id: null });
    expect(profileUpdate).toHaveBeenCalledWith({ referred_by_user_id: null });
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("reverts the application update when the profile sync fails", async () => {
    const appUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const appUpdate = vi.fn(() => ({ eq: appUpdateEq }));
    const profileUpdate = vi.fn(() => ({
      eq: vi.fn().mockResolvedValue({ error: { message: "profiles write failed" } }),
    }));
    mockFrom.mockImplementation((table: string) => {
      if (table === "applications") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: { id: "app-1", user_id: "applicant-1", referred_by_user_id: "old-member" },
                error: null,
              }),
            })),
          })),
          update: appUpdate,
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              // restrictToEligibleReferrers(): .in("role", …)
              in: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: { id: "member-1" }, error: null }),
              })),
            })),
          })),
          update: profileUpdate,
        };
      }
      return {};
    });

    const result = await updateApplicationReferrer("app-1", "member-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("the referrer was not changed");
    // Second application update restores the previous value, so the two columns agree.
    expect(appUpdate).toHaveBeenNthCalledWith(1, { referred_by_user_id: "member-1" });
    expect(appUpdate).toHaveBeenNthCalledWith(2, { referred_by_user_id: "old-member" });
    // A concurrent read could have cached the intermediate value before the revert.
    expect(invalidate.adminApplications).toHaveBeenCalled();
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });

  it("reports an unreconciled split when the revert also fails", async () => {
    const appUpdate = vi
      .fn()
      .mockImplementationOnce(() => ({ eq: vi.fn().mockResolvedValue({ error: null }) }))
      .mockImplementationOnce(() => ({ eq: vi.fn().mockResolvedValue({ error: { message: "revert failed" } }) }));
    mockFrom.mockImplementation((table: string) => {
      if (table === "applications") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: { id: "app-1", user_id: "applicant-1", referred_by_user_id: null },
                error: null,
              }),
            })),
          })),
          update: appUpdate,
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              // restrictToEligibleReferrers(): .in("role", …)
              in: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: { id: "member-1" }, error: null }),
              })),
            })),
          })),
          update: vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ error: { message: "profiles write failed" } }) })),
        };
      }
      return {};
    });

    const result = await updateApplicationReferrer("app-1", "member-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("now disagree");
    expect(invalidate.adminApplications).toHaveBeenCalled();
  });

  it("rejects a referrer that fails the eligibility rule, even by direct call", async () => {
    // The picker filters candidates, but a server action is a public endpoint —
    // the write has to enforce the rule too.
    const appUpdate = vi.fn();
    mockFrom.mockImplementation((table: string) => {
      if (table === "applications") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: { id: "app-1", user_id: "applicant-1", referred_by_user_id: null },
                error: null,
              }),
            })),
          })),
          update: appUpdate,
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              // Eligibility filter excludes this profile, so nothing comes back.
              in: vi.fn(() => ({ maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) })),
            })),
          })),
        };
      }
      return {};
    });

    const result = await updateApplicationReferrer("app-1", "applicant-2");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("can't be set as a referrer");
    expect(appUpdate).not.toHaveBeenCalled();
  });

  it("rejects a non-admin caller", async () => {
    mockRequireAdminProfile.mockRejectedValue(new Error("Admin access required"));

    const result = await updateApplicationReferrer("app-1", "member-1");

    expect(result.success).toBe(false);
    expect(mockFrom).not.toHaveBeenCalled();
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
