import type { SupabaseClient } from "@supabase/supabase-js";
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import { ForbiddenError, NotFoundError } from "@/lib/errors/errors";
import type { Database } from "@/types/database";

import {
  ADMIN_LEVEL_ROLES,
  getProfileByEmail,
  getProfileById,
  getProfileSummaryById,
  hasProfileRole,
  isAdminLevelRole,
  listProfiles,
  PROFILE_FIELDS,
  type ProfileRole,
  requireAdminProfile,
  requireAdminProfileWithRoles,
  requireProfileRole,
  restrictToEligibleReferrers,
} from "./profiles";

type Client = SupabaseClient<Database>;

// Mock Supabase client
function createMockClient() {
  const mockSingle = vi.fn().mockResolvedValue({ data: { id: "123" }, error: null });
  const mockEq = vi.fn().mockReturnValue({ single: mockSingle, eq: vi.fn() });
  const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
  const mockFrom = vi.fn().mockReturnValue({ select: mockSelect });

  return {
    from: mockFrom,
    _mocks: { mockFrom, mockSelect, mockEq, mockSingle },
  } as unknown as Client & {
    _mocks: {
      mockFrom: typeof mockFrom;
      mockSelect: typeof mockSelect;
      mockEq: typeof mockEq;
      mockSingle: typeof mockSingle;
    };
  };
}

describe("PROFILE_FIELDS", () => {
  it("exports expected field constants", () => {
    expect(PROFILE_FIELDS.summary).toBe("id, name, first_name, last_name, email, role, status");
    expect(PROFILE_FIELDS.forEmail).toBe("id, name, first_name, last_name, email");
    expect(PROFILE_FIELDS.forAuth).toBe("id, role, status");
    expect(PROFILE_FIELDS.forRole).toBe("id, role");
    expect(PROFILE_FIELDS.full).toBe("*");
  });
});

describe("ADMIN_LEVEL_ROLES", () => {
  it("contains admin and super_admin", () => {
    expect(ADMIN_LEVEL_ROLES).toEqual(["admin", "super_admin"]);
  });
});

describe("isAdminLevelRole", () => {
  it("returns true for admin", () => {
    expect(isAdminLevelRole("admin")).toBe(true);
  });

  it("returns true for super_admin", () => {
    expect(isAdminLevelRole("super_admin")).toBe(true);
  });

  it("returns false for member (includes returns false)", () => {
    expect(isAdminLevelRole("member")).toBe(false);
  });

  it("returns false for null (short-circuit false branch)", () => {
    expect(isAdminLevelRole(null)).toBe(false);
  });

  it("returns false for undefined", () => {
    expect(isAdminLevelRole(undefined)).toBe(false);
  });
});

describe("getProfileById", () => {
  it("queries profiles table with id and default fields", async () => {
    const client = createMockClient();

    await getProfileById(client, "user-123");

    expect(client._mocks.mockFrom).toHaveBeenCalledWith("profiles");
    expect(client._mocks.mockSelect).toHaveBeenCalledWith(PROFILE_FIELDS.summary);
    expect(client._mocks.mockEq).toHaveBeenCalledWith("id", "user-123");
    expect(client._mocks.mockSingle).toHaveBeenCalled();
  });

  it("uses custom fields when provided", async () => {
    const client = createMockClient();

    await getProfileById(client, "user-123", PROFILE_FIELDS.forAuth);

    expect(client._mocks.mockSelect).toHaveBeenCalledWith(PROFILE_FIELDS.forAuth);
  });
});

describe("getProfileByEmail", () => {
  it("queries profiles table with email and default fields", async () => {
    const client = createMockClient();

    await getProfileByEmail(client, "test@example.com");

    expect(client._mocks.mockFrom).toHaveBeenCalledWith("profiles");
    expect(client._mocks.mockSelect).toHaveBeenCalledWith(PROFILE_FIELDS.summary);
    expect(client._mocks.mockEq).toHaveBeenCalledWith("email", "test@example.com");
    expect(client._mocks.mockSingle).toHaveBeenCalled();
  });

  it("uses custom fields when provided", async () => {
    const client = createMockClient();

    await getProfileByEmail(client, "test@example.com", "id, email");

    expect(client._mocks.mockSelect).toHaveBeenCalledWith("id, email");
  });
});

describe("listProfiles", () => {
  function createSimpleMockClient() {
    const mockEq = vi.fn().mockReturnThis();
    const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
    const mockFrom = vi.fn().mockReturnValue({ select: mockSelect });
    return { client: { from: mockFrom } as unknown as Client, mockFrom, mockSelect, mockEq };
  }

  it("queries profiles table with default fields and no filters", () => {
    const { client, mockFrom, mockSelect, mockEq } = createSimpleMockClient();

    listProfiles(client);

    expect(mockFrom).toHaveBeenCalledWith("profiles");
    expect(mockSelect).toHaveBeenCalledWith(PROFILE_FIELDS.summary);
    expect(mockEq).not.toHaveBeenCalled();
  });

  it("applies role filter", () => {
    const { client, mockEq } = createSimpleMockClient();

    listProfiles(client, { role: "admin" });

    expect(mockEq).toHaveBeenCalledWith("role", "admin");
  });

  it("applies status filter", () => {
    const { client, mockEq } = createSimpleMockClient();

    listProfiles(client, { status: "active" });

    expect(mockEq).toHaveBeenCalledWith("status", "active");
  });

  it("applies multiple filters", () => {
    const { client, mockEq } = createSimpleMockClient();

    listProfiles(client, { role: "member", status: "active" });

    expect(mockEq).toHaveBeenCalledWith("role", "member");
    expect(mockEq).toHaveBeenCalledWith("status", "active");
  });

  it("uses custom fields when provided", () => {
    const { client, mockSelect } = createSimpleMockClient();

    listProfiles(client, {}, PROFILE_FIELDS.forEmail);

    expect(mockSelect).toHaveBeenCalledWith(PROFILE_FIELDS.forEmail);
  });
});

function createClientForRequireAdmin(singleResult: {
  data: Record<string, unknown> | null;
  error: { message: string; code?: string } | null;
}) {
  const mockSingle = vi.fn().mockResolvedValue(singleResult);
  const mockEq = vi.fn().mockReturnValue({ single: mockSingle });
  const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
  const mockFrom = vi.fn().mockReturnValue({ select: mockSelect });
  return { client: { from: mockFrom } as unknown as Client };
}

describe("requireAdminProfile", () => {
  it("returns the profile row when role is admin", async () => {
    const { client } = createClientForRequireAdmin({
      data: { id: "u1", role: "admin", status: "active" },
      error: null,
    });
    await expect(requireAdminProfile(client, "u1")).resolves.toEqual({
      id: "u1",
      role: "admin",
      status: "active",
    });
  });

  it("returns the profile row when role is super_admin", async () => {
    const { client } = createClientForRequireAdmin({
      data: { id: "u1", role: "super_admin", status: "active" },
      error: null,
    });
    await expect(requireAdminProfile(client, "u1")).resolves.toMatchObject({ role: "super_admin" });
  });

  it("throws ForbiddenError when role is not admin", async () => {
    const { client } = createClientForRequireAdmin({
      data: { id: "u1", role: "member", status: "active" },
      error: null,
    });
    await expect(requireAdminProfile(client, "u1")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("throws NotFoundError when profile is missing", async () => {
    const { client } = createClientForRequireAdmin({
      data: null,
      error: null,
    });
    await expect(requireAdminProfile(client, "u1")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("throws NotFoundError when PostgREST returns PGRST116", async () => {
    const { client } = createClientForRequireAdmin({
      data: null,
      error: { message: "JSON object requested, multiple (or no) rows returned", code: "PGRST116" },
    });
    await expect(requireAdminProfile(client, "u1")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("wraps non-PGRST116 errors from profile lookup as ActionError(DATABASE)", async () => {
    const dbErr = { message: "canceling statement due to statement timeout", code: "57014" };
    const { client } = createClientForRequireAdmin({
      data: null,
      error: dbErr,
    });
    await expect(requireAdminProfile(client, "u1")).rejects.toMatchObject({ code: "DATABASE" });
  });
});

describe("getProfileSummaryById", () => {
  it("returns profile summary on success", async () => {
    const profile = {
      id: "u1",
      name: "Test User",
      first_name: "Test",
      last_name: "User",
      email: "test@example.com",
      role: "member",
      status: "active",
    };
    const { client } = createClientForRequireAdmin({ data: profile, error: null });
    await expect(getProfileSummaryById(client, "u1")).resolves.toEqual(profile);
  });

  it("throws NotFoundError when profile is missing", async () => {
    const { client } = createClientForRequireAdmin({ data: null, error: null });
    await expect(getProfileSummaryById(client, "u1")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("throws NotFoundError on PGRST116", async () => {
    const { client } = createClientForRequireAdmin({
      data: null,
      error: { message: "no rows", code: "PGRST116" },
    });
    await expect(getProfileSummaryById(client, "u1")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("throws ActionError(DATABASE) on other DB errors", async () => {
    const { client } = createClientForRequireAdmin({
      data: null,
      error: { message: "timeout", code: "57014" },
    });
    await expect(getProfileSummaryById(client, "u1")).rejects.toMatchObject({ code: "DATABASE" });
  });
});

describe("hasProfileRole", () => {
  it("returns true when role matches", async () => {
    const { client } = createClientForRequireAdmin({
      data: { id: "u1", role: "admin" },
      error: null,
    });
    await expect(hasProfileRole(client, "u1", ADMIN_LEVEL_ROLES)).resolves.toBe(true);
  });

  it("returns true for super_admin against admin-level roles", async () => {
    const { client } = createClientForRequireAdmin({
      data: { id: "u1", role: "super_admin" },
      error: null,
    });
    await expect(hasProfileRole(client, "u1", ADMIN_LEVEL_ROLES)).resolves.toBe(true);
  });

  it("returns false when role does not match", async () => {
    const { client } = createClientForRequireAdmin({
      data: { id: "u1", role: "member" },
      error: null,
    });
    await expect(hasProfileRole(client, "u1", ADMIN_LEVEL_ROLES)).resolves.toBe(false);
  });

  it("returns false on DB error", async () => {
    const { client } = createClientForRequireAdmin({
      data: null,
      error: { message: "error" },
    });
    await expect(hasProfileRole(client, "u1", ADMIN_LEVEL_ROLES)).resolves.toBe(false);
  });

  it("returns false when profile does not exist", async () => {
    const { client } = createClientForRequireAdmin({ data: null, error: null });
    await expect(hasProfileRole(client, "u1", ADMIN_LEVEL_ROLES)).resolves.toBe(false);
  });
});

describe("requireProfileRole", () => {
  it("returns the role when it matches", async () => {
    const { client } = createClientForRequireAdmin({
      data: { id: "u1", role: "admin" },
      error: null,
    });
    await expect(requireProfileRole(client, "u1", ADMIN_LEVEL_ROLES)).resolves.toBe("admin");
  });

  it("throws ForbiddenError when role does not match", async () => {
    const { client } = createClientForRequireAdmin({
      data: { id: "u1", role: "member" },
      error: null,
    });
    await expect(requireProfileRole(client, "u1", ADMIN_LEVEL_ROLES)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("throws NotFoundError when profile is missing", async () => {
    const { client } = createClientForRequireAdmin({ data: null, error: null });
    await expect(requireProfileRole(client, "u1", ADMIN_LEVEL_ROLES)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("throws NotFoundError on PGRST116", async () => {
    const { client } = createClientForRequireAdmin({
      data: null,
      error: { message: "no rows", code: "PGRST116" },
    });
    await expect(requireProfileRole(client, "u1", ADMIN_LEVEL_ROLES)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("throws ActionError(DATABASE) on other DB errors", async () => {
    const { client } = createClientForRequireAdmin({
      data: null,
      error: { message: "timeout", code: "57014" },
    });
    await expect(requireProfileRole(client, "u1", ADMIN_LEVEL_ROLES)).rejects.toMatchObject({ code: "DATABASE" });
  });
});

// ── Arbitraries ──────────────────────────────────────────────────────────────
const ALL_ROLES: ProfileRole[] = ["applicant", "member", "admin", "super_admin"];
const roleArb = fc.constantFrom<ProfileRole>(...ALL_ROLES);
const roleSubsetArb = fc.subarray(ALL_ROLES, { minLength: 1 }).map((arr) => arr as readonly ProfileRole[]);

// ── State-based tests ────────────────────────────────────────────────────────
describe("state-based: auth/query behaviour", () => {
  it("requireAdminProfile accepts admin and super_admin, rejects others", async () => {
    for (const role of ALL_ROLES) {
      const { client } = createClientForRequireAdmin({
        data: { id: "u1", role, status: "active" },
        error: null,
      });
      if (role === "admin" || role === "super_admin") {
        await expect(requireAdminProfile(client, "u1")).resolves.toMatchObject({ role });
      } else {
        await expect(requireAdminProfile(client, "u1")).rejects.toBeInstanceOf(ForbiddenError);
      }
    }
  });

  it("hasProfileRole and requireProfileRole agree on auth decisions", async () => {
    for (const role of ALL_ROLES) {
      const { client: c1 } = createClientForRequireAdmin({
        data: { id: "u1", role },
        error: null,
      });
      const { client: c2 } = createClientForRequireAdmin({
        data: { id: "u1", role },
        error: null,
      });
      const hasResult = await hasProfileRole(c1, "u1", ADMIN_LEVEL_ROLES);
      if (hasResult) {
        await expect(requireProfileRole(c2, "u1", ADMIN_LEVEL_ROLES)).resolves.toBe(role);
      } else {
        await expect(requireProfileRole(c2, "u1", ADMIN_LEVEL_ROLES)).rejects.toBeInstanceOf(ForbiddenError);
      }
    }
  });

  it("DB error makes hasProfileRole return false, requireProfileRole throw", async () => {
    const dbErr = { message: "timeout", code: "57014" };
    const { client: c1 } = createClientForRequireAdmin({ data: null, error: dbErr });
    const { client: c2 } = createClientForRequireAdmin({ data: null, error: dbErr });

    await expect(hasProfileRole(c1, "u1", ADMIN_LEVEL_ROLES)).resolves.toBe(false);
    await expect(requireProfileRole(c2, "u1", ADMIN_LEVEL_ROLES)).rejects.toMatchObject({ code: "DATABASE" });
  });
});

describe("requireAdminProfileWithRoles", () => {
  it("returns adminRoles and isDeveloper=false for an admin user", async () => {
    const { client } = createClientForRequireAdmin({
      data: { id: "u1", role: "admin", admin_roles: ["super_admin"], is_developer: false },
      error: null,
    });
    const result = await requireAdminProfileWithRoles(client, "u1");
    expect(result).toEqual({ adminRoles: ["super_admin"], isDeveloper: false });
  });

  it("returns empty adminRoles when admin_roles is null", async () => {
    const { client } = createClientForRequireAdmin({
      data: { id: "u1", role: "admin", admin_roles: null, is_developer: false },
      error: null,
    });
    const result = await requireAdminProfileWithRoles(client, "u1");
    expect(result.adminRoles).toEqual([]);
  });

  it("allows access for is_developer=true regardless of role", async () => {
    const { client } = createClientForRequireAdmin({
      data: { id: "u1", role: "member", admin_roles: [], is_developer: true },
      error: null,
    });
    const result = await requireAdminProfileWithRoles(client, "u1");
    expect(result.isDeveloper).toBe(true);
    expect(result.adminRoles).toEqual([]);
  });

  it("throws ForbiddenError when role is not admin and is_developer is false", async () => {
    const { client } = createClientForRequireAdmin({
      data: { id: "u1", role: "member", admin_roles: [], is_developer: false },
      error: null,
    });
    await expect(requireAdminProfileWithRoles(client, "u1")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("throws ActionError(DATABASE) when data is null", async () => {
    const { client } = createClientForRequireAdmin({ data: null, error: null });
    await expect(requireAdminProfileWithRoles(client, "u1")).rejects.toMatchObject({ code: "DATABASE" });
  });

  it("throws ActionError(DATABASE) on DB error", async () => {
    const { client } = createClientForRequireAdmin({
      data: null,
      error: { message: "connection refused", code: "08006" },
    });
    await expect(requireAdminProfileWithRoles(client, "u1")).rejects.toMatchObject({ code: "DATABASE" });
  });
});

// ── Property-based tests ─────────────────────────────────────────────────────
describe("property-based: core invariants", () => {
  it("hasProfileRole ↔ requireProfileRole parity: has=true ⟺ require resolves", async () => {
    await fc.assert(
      fc.asyncProperty(roleArb, roleSubsetArb, async (role, allowedRoles) => {
        const { client: c1 } = createClientForRequireAdmin({
          data: { id: "u1", role },
          error: null,
        });
        const { client: c2 } = createClientForRequireAdmin({
          data: { id: "u1", role },
          error: null,
        });

        const has = await hasProfileRole(c1, "u1", allowedRoles);
        if (has) {
          const resolved = await requireProfileRole(c2, "u1", allowedRoles);
          expect(resolved).toBe(role);
        } else {
          await expect(requireProfileRole(c2, "u1", allowedRoles)).rejects.toBeInstanceOf(ForbiddenError);
        }
      }),
      { numRuns: 15 },
    );
  });

  it("no privilege escalation: non-admin role never passes admin-level check", async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom<ProfileRole>("applicant", "member"), async (role) => {
        const { client } = createClientForRequireAdmin({
          data: { id: "u1", role },
          error: null,
        });
        const result = await hasProfileRole(client, "u1", ADMIN_LEVEL_ROLES);
        expect(result).toBe(false);
      }),
      { numRuns: 10 },
    );
  });

  it("role-set equivalence: role ∈ allowedRoles ⟺ hasProfileRole returns true", async () => {
    await fc.assert(
      fc.asyncProperty(roleArb, roleSubsetArb, async (role, allowedRoles) => {
        const { client } = createClientForRequireAdmin({
          data: { id: "u1", role },
          error: null,
        });
        const result = await hasProfileRole(client, "u1", allowedRoles);
        expect(result).toBe(allowedRoles.includes(role));
      }),
      { numRuns: 15 },
    );
  });

  it("requireAdminProfileWithRoles grants isDeveloper access for non-admin role", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<ProfileRole>("applicant", "member"),
        fc.array(fc.string(), { maxLength: 3 }),
        async (role, adminRoles) => {
          const { client } = createClientForRequireAdmin({
            data: { id: "u1", role, admin_roles: adminRoles, is_developer: true },
            error: null,
          });
          const result = await requireAdminProfileWithRoles(client, "u1");
          expect(result.isDeveloper).toBe(true);
        },
      ),
      { numRuns: 10 },
    );
  });

  it("requireProfileRole returns the actual role on success, not a different allowed role", async () => {
    await fc.assert(
      fc.asyncProperty(roleArb, roleSubsetArb, async (role, allowedRoles) => {
        fc.pre(allowedRoles.includes(role));
        const { client } = createClientForRequireAdmin({
          data: { id: "u1", role },
          error: null,
        });
        const resolved = await requireProfileRole(client, "u1", allowedRoles);
        expect(resolved).toBe(role);
      }),
      { numRuns: 15 },
    );
  });
});

describe("restrictToEligibleReferrers", () => {
  // One rule for all three surfaces that write referred_by_user_id: the public
  // /apply?ref= link, the member profile picker, and the admin applicant picker.
  const makeQuery = () => {
    const calls: Array<[string, unknown]> = [];
    const query = {
      calls,
      in(column: string, values: readonly string[]) {
        calls.push([`in:${column}`, values]);
        return this;
      },
      eq(column: string, value: string) {
        calls.push([`eq:${column}`, value]);
        return this;
      },
    };
    return query;
  };

  it("admits members, admins and super admins", () => {
    const query = restrictToEligibleReferrers(makeQuery());

    expect(query.calls).toEqual([["in:role", ["member", "admin", "super_admin"]]]);
  });

  it("filters on role, not just status — an applicant is never eligible", () => {
    // Applicants keep role "applicant" through every status, so a status-only
    // filter would admit them as soon as the lifecycle shifts.
    const [[, roles]] = restrictToEligibleReferrers(makeQuery()).calls;

    expect(roles).not.toContain("applicant");
  });

  it("does not filter on status — vouching outlives participation", () => {
    // A member who sits a year out (or is deactivated) still refers people, and
    // those referrals are often recorded after the fact. Gating on status would
    // make exactly those people unselectable.
    const query = restrictToEligibleReferrers(makeQuery());

    expect(query.calls.map(([call]) => call)).not.toContain("eq:status");
  });

  it("returns the same builder so callers can keep chaining", () => {
    const query = makeQuery();

    expect(restrictToEligibleReferrers(query)).toBe(query);
  });
});
