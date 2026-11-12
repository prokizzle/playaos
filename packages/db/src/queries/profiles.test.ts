import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.fn();
const mockFindMany = vi.fn();
const mockGroupBy = vi.fn();
const mockOrderBy = vi.fn();
const mockLimit = vi.fn();
const mockInnerJoin = vi.fn();
const mockCampYearFindFirst = vi.fn();
// Each mock takes what the query builder passes, so mock.calls[n][0] is the SQL a test renders.
const mockWhere = vi.fn<(where: SQL) => unknown>(() => ({
  groupBy: () => mockGroupBy(),
  orderBy: (...a: unknown[]) => mockOrderBy(...a),
  limit: (...a: unknown[]) => mockLimit(...a),
}));
const mockFrom = vi.fn<(...a: unknown[]) => unknown>(() => ({
  where: (where: SQL) => mockWhere(where),
  innerJoin: (...a: unknown[]) => mockInnerJoin(...a),
}));
const mockSelect = vi.fn(() => ({ from: (...a: unknown[]) => mockFrom(...a) }));

vi.mock("../client", () => ({
  dbAdmin: {
    query: {
      profiles: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
      campYears: {
        findFirst: (...args: unknown[]) => mockCampYearFindFirst(...args),
      },
    },
    select: () => mockSelect(),
  },
}));

import {
  countProfiles,
  countProfilesByRoleAndStatus,
  directoryDisplayName,
  getDirectoryMemberDetail,
  getMemberProfileForSupabaseUser,
  getProfileByEmail,
  getProfileById,
  getProfileIdBySupabaseUser,
  listDirectoryProfiles,
  listProfiles,
  profileInOrgWhere,
} from "./profiles";

const dialect = new PgDialect();
const ANNUAL_2031 = { kind: "annual", year: 2031 } as const;
function rendered(where: SQL): { sql: string; params: unknown[] } {
  const query = dialect.sqlToQuery(where);
  return { sql: query.sql, params: query.params };
}

describe("profile queries", () => {
  beforeEach(() => {
    mockFindFirst.mockReset();
    mockFindMany.mockReset();
    mockSelect.mockReset();
    mockFrom.mockReset();
    mockWhere.mockReset();
    mockGroupBy.mockReset();
    mockOrderBy.mockReset();
    mockLimit.mockReset();
    mockInnerJoin.mockReset();
    mockCampYearFindFirst.mockReset();
    mockGroupBy.mockResolvedValue([{ role: "member", status: "active", count: 3 }]);
    mockWhere.mockReturnValue({
      groupBy: (...a: unknown[]) => mockGroupBy(...a),
      orderBy: (...a: unknown[]) => mockOrderBy(...a),
      limit: (...a: unknown[]) => mockLimit(...a),
    });
    mockInnerJoin.mockReturnValue({ where: (where: SQL) => mockWhere(where) });
    mockFrom.mockReturnValue({
      where: (where: SQL) => mockWhere(where),
      innerJoin: (...a: unknown[]) => mockInnerJoin(...a),
    });
    mockSelect.mockReturnValue({ from: (...a: unknown[]) => mockFrom(...a) });
  });

  it("uses exactly the same trimmed name/email predicate for list and count", async () => {
    mockFindMany.mockResolvedValue([]);
    await listProfiles("org-1", { search: "  José%_  ", role: "member" });
    const listed = rendered(mockFindMany.mock.calls[0][0].where);
    mockWhere.mockResolvedValueOnce([{ count: 2 }]);
    expect(await countProfiles("org-1", { search: "  José%_  ", role: "member" })).toBe(2);
    expect(rendered(mockWhere.mock.calls[0][0])).toEqual(listed);
    expect(listed.sql).toContain("public.word_similarity");
    expect(listed.sql).toContain('"profiles"."email" ilike');
    expect(listed.params).toEqual(["org-1", "member", "José%_", "José%_", "%José\\%\\_%"]);
  });

  it("omits blank name search in list and keeps the tenant predicate", async () => {
    mockFindMany.mockResolvedValue([]);
    await listProfiles("org-1", { search: "  " });
    const query = rendered(mockFindMany.mock.calls[0][0].where);
    expect(query.params).toEqual(["org-1"]);
    expect(query.sql).not.toContain("word_similarity");
  });

  it("directory predicates use literal name/playa-name/city search and scoped membership", async () => {
    mockFindMany.mockResolvedValue([]);
    await listProfiles("org-1", {
      directory: true,
      id: "profile-1",
      search: "100%_",
      homeCity: "New_",
      shelterId: "shelter-1",
      shiftTypeId: "type-1",
      year: 2030,
    });
    const query = mockFindMany.mock.calls[0][0];
    const where = rendered(query.where);
    expect(where.sql).toContain('"profiles"."org_id"');
    expect(where.sql).toContain('"profiles"."playa_name"');
    expect(where.sql).toContain("public.word_similarity");
    expect(where.sql).not.toContain('"profiles"."email"');
    expect(where.sql).toContain('"profiles"."is_test_account"');
    expect(where.params).toEqual(
      expect.arrayContaining(["org-1", "member", "admin", false, "profile-1", "%100\\%\\_%", "%New\\_%"]),
    );
    expect(mockWhere).toHaveBeenCalledTimes(3);
    const subqueries = mockWhere.mock.calls.map(([where]) => rendered(where));
    expect(subqueries[0].params).toEqual(["org-1", "shelter-1", "confirmed"]);
    const shelterJoin = rendered(mockInnerJoin.mock.calls[0][1]);
    expect(shelterJoin.params).toEqual(["org-1"]);
    expect(shelterJoin.sql).toContain('"shelters"."org_id"');
    expect(shelterJoin.sql).toContain('"shelters"."id" = "shelter_assignments"."shelter_id"');
    expect(subqueries[1].params).toEqual(["org-1", "type-1", 2030]);
    expect(subqueries[2].params).toContain("org-1");
    expect(subqueries[2].sql).toContain('"canceled_at" is null');
    expect(subqueries[2].sql).toContain('"waitlisted_at" is null');
    expect(query.orderBy).toHaveLength(2);
  });

  it.each([
    ["an event's shifts", { eventId: "event-1", year: 2030 }, ["org-1", "type-1", "event-1"], '"shifts"."event_id" = '],
    ["the year's event-less shifts", { year: 2030 }, ["org-1", "type-1", 2030], '"shifts"."event_id" is null'],
  ])("the shift-type filter reads %s only (ADR-132)", async (_name, scope, params, sql) => {
    mockFindMany.mockResolvedValue([]);
    await listProfiles("org-1", { directory: true, shiftTypeId: "type-1", ...scope });
    const shiftQuery = rendered(mockWhere.mock.calls[0][0]);
    expect(shiftQuery.params).toEqual(params);
    expect(shiftQuery.sql).toContain(sql);
  });

  it("skips the shift-type filter with neither an event nor a year", async () => {
    mockFindMany.mockResolvedValue([]);
    await listProfiles("org-1", { directory: true, shiftTypeId: "type-1" });
    expect(mockWhere).not.toHaveBeenCalled();
  });

  it("getProfileById queries by id and org", async () => {
    mockFindFirst.mockResolvedValue({ id: "p1" });
    const r = await getProfileById("p1", "org-1");
    expect(r).toMatchObject({ id: "p1" });
    expect(mockFindFirst).toHaveBeenCalled();
  });

  it("getProfileByEmail queries by email and org", async () => {
    mockFindFirst.mockResolvedValue({ email: "a@b.co" });
    const r = await getProfileByEmail("a@b.co", "org-1");
    expect(r?.email).toBe("a@b.co");
  });

  it("getProfileIdBySupabaseUser returns the profile id when a row is found", async () => {
    mockFindFirst.mockResolvedValue({ id: "p1" });
    const r = await getProfileIdBySupabaseUser("supabase-user-1", "org-1");
    expect(r).toBe("p1");
    expect(mockFindFirst).toHaveBeenCalled();
  });

  it("getProfileIdBySupabaseUser returns null when no row is found", async () => {
    mockFindFirst.mockResolvedValue(undefined);
    const r = await getProfileIdBySupabaseUser("supabase-user-1", "org-1");
    expect(r).toBeNull();
  });

  it("profileInOrgWhere requires the profile id, org, and Supabase user to match", () => {
    const where = profileInOrgWhere("profile-1", "org-1", "supabase-user-1");

    const query = rendered(where);

    expect(query.sql).toContain('"profiles"."id" = $1');
    expect(query.sql).toContain('"profiles"."org_id" = $2');
    expect(query.sql).toContain('"profiles"."supabase_user_id" = $3');
    expect(query.params).toEqual(["profile-1", "org-1", "supabase-user-1"]);
  });

  it("listProfiles scopes to an event's attending participants when eventId + attending are set", async () => {
    mockFindMany.mockResolvedValue([]);
    await listProfiles("org-1", { eventId: "event-1", attending: true });
    expect(mockFindMany).toHaveBeenCalled();
    // The participation subquery is built through the mocked select chain; its WHERE is real SQL.
    // One correlated subquery checks both participation and attendance.
    const wheres = mockWhere.mock.calls.map(([where]) => rendered(where));
    expect(wheres).toHaveLength(1);
    expect(wheres[0].sql).toContain('"event_participations"."profile_id" = "profiles"."id"');
    expect(wheres[0].sql).toContain('"event_participations"."attendance_response" = $');
    expect(wheres[0].params).toEqual([
      "org-1",
      "event-1",
      "pending",
      "confirmed",
      "waitlisted",
      "legacy_unknown",
      "attending",
    ]);
  });

  it("listProfiles keeps attending=false inside the event's participants", async () => {
    mockFindMany.mockResolvedValue([]);
    await listProfiles("org-1", { eventId: "event-1", attending: false });
    const wheres = mockWhere.mock.calls.map(([where]) => rendered(where));
    expect(wheres).toHaveLength(1);
    // IS DISTINCT FROM keeps a participant who has not answered (NULL) in the not-attending set.
    expect(wheres[0].sql).toContain('"event_participations"."attendance_response" IS DISTINCT FROM $');
    expect(wheres[0].params).toEqual([
      "org-1",
      "event-1",
      "pending",
      "confirmed",
      "waitlisted",
      "legacy_unknown",
      "attending",
    ]);
  });

  it("listProfiles scopes to visible event participation when eventId is set without attending", async () => {
    mockFindMany.mockResolvedValue([]);
    await listProfiles("org-1", { eventId: "event-1" });
    const wheres = mockWhere.mock.calls.map(([where]) => rendered(where));
    expect(wheres).toHaveLength(1);
    expect(wheres[0].params).toEqual(["org-1", "event-1", "pending", "confirmed", "waitlisted", "legacy_unknown"]);
    expect(wheres[0].sql).not.toContain("attendance_response");
  });

  it("listProfiles applies role filter", async () => {
    mockFindMany.mockResolvedValue([]);
    await listProfiles("org-1", { role: "admin" });
    expect(mockFindMany).toHaveBeenCalled();
  });

  it("listProfiles applies status filter", async () => {
    mockFindMany.mockResolvedValue([]);
    await listProfiles("org-1", { status: "pending" });
    expect(mockFindMany).toHaveBeenCalled();
  });

  it("countProfilesByRoleAndStatus returns grouped counts", async () => {
    const rows = await countProfilesByRoleAndStatus("org-1");
    expect(rows).toEqual([{ role: "member", status: "active", count: 3 }]);
    expect(mockSelect).toHaveBeenCalled();
  });
});

describe("directoryDisplayName", () => {
  it("shortens to First L. by default", () => {
    expect(directoryDisplayName("Ada Lovelace", null, "name")).toBe("Ada L.");
    expect(directoryDisplayName("Ada Lovelace", "Sparkle", null)).toBe("Ada L.");
  });
  it("single word or empty", () => {
    expect(directoryDisplayName("Ada", null, "name")).toBe("Ada");
    expect(directoryDisplayName("", null, "name")).toBe("Unknown");
  });
  it("playa_name prefers playaName, falls back to short", () => {
    expect(directoryDisplayName("Ada Lovelace", "Sparkle", "playa_name")).toBe("Sparkle");
    expect(directoryDisplayName("Ada Lovelace", null, "playa_name")).toBe("Ada L.");
  });
  it("both combines", () => {
    expect(directoryDisplayName("Ada Lovelace", "Sparkle", "both")).toBe('Ada L. "Sparkle"');
    expect(directoryDisplayName("Ada Lovelace", null, "both")).toBe("Ada L.");
  });
});

describe("listDirectoryProfiles", () => {
  beforeEach(() => {
    // This describe is outside "profile queries", so reset the leaf mocks it
    // asserts call counts on between its own tests.
    mockWhere.mockClear();
    mockCampYearFindFirst.mockReset();
    mockOrderBy.mockReset();
    mockInnerJoin.mockReset();
    mockInnerJoin.mockReturnValue({ where: (where: SQL) => mockWhere(where) });
  });

  it("returns the org's safe rows", async () => {
    const row = {
      id: "p1",
      name: "Ada Lovelace",
      playaName: null,
      directoryNameDisplay: "name",
      profilePhotoPath: null,
      homeCity: "SF",
      role: "member",
      is747: false,
    };
    // First orderBy resolves the profile rows, second resolves the admin-teams join.
    mockOrderBy.mockResolvedValueOnce([row]).mockResolvedValueOnce([]);
    const rows = await listDirectoryProfiles("org-1", {}, ANNUAL_2031);
    expect(rows).toEqual([{ ...row, adminTitle: null }]);
    expect(mockWhere).toHaveBeenCalled();
    expect(mockOrderBy).toHaveBeenCalled();
  });

  it("applies a name search", async () => {
    mockOrderBy.mockResolvedValueOnce([{ id: "p1", name: "Ada" }]).mockResolvedValueOnce([]);
    const rows = await listDirectoryProfiles("org-1", { search: "ada" }, ANNUAL_2031);
    const predicate = rendered(mockWhere.mock.calls[0][0]);
    expect(predicate.sql).toContain("public.word_similarity");
    expect(predicate.sql).not.toContain('"profiles"."email"');
    expect(predicate.sql).not.toContain('"profiles"."playa_name"');
    expect(predicate.params).toContain("ada");
    expect(rows).toEqual([{ id: "p1", name: "Ada", adminTitle: null }]);
    // Only the admin-teams join runs; attendance is the caller's, from its resolved scope.
    expect(mockInnerJoin).toHaveBeenCalledTimes(1);
  });

  it("narrows to the given profiles, and an empty list reads nothing", async () => {
    mockOrderBy.mockResolvedValueOnce([{ id: "p2", name: "Bo" }]).mockResolvedValueOnce([]);
    await listDirectoryProfiles("org-1", { profileIds: ["p2"] }, ANNUAL_2031);
    const predicate = rendered(mockWhere.mock.calls[0][0]);
    expect(predicate.sql).toContain('"profiles"."id" in');
    expect(predicate.params).toContain("p2");

    mockWhere.mockClear();
    await expect(listDirectoryProfiles("org-1", { profileIds: [] }, ANNUAL_2031)).resolves.toEqual([]);
    expect(mockWhere).not.toHaveBeenCalled();
  });

  it("labels admin teams with the caller's year, never the active camp year or the clock (playa-0i3qp.11.73)", async () => {
    mockOrderBy.mockResolvedValueOnce([{ id: "p1", name: "Ada" }]).mockResolvedValueOnce([]);
    await listDirectoryProfiles("org-1", {}, ANNUAL_2031);
    const teams = rendered(mockWhere.mock.calls[1][0]);
    expect(teams.params).toContain(2031);
    expect(teams.params).not.toContain(new Date().getFullYear());
    expect(mockCampYearFindFirst).not.toHaveBeenCalled();
  });
});

describe("getDirectoryMemberDetail", () => {
  beforeEach(() => {
    // This describe is outside "profile queries", so reset the leaf mocks it
    // asserts on (call counts + queued once-values) between its own tests.
    mockLimit.mockReset();
    mockCampYearFindFirst.mockReset();
    mockOrderBy.mockReset();
  });

  const memberRow = (over: Record<string, unknown>) => ({
    id: "m1",
    name: "Ada",
    playaName: null,
    directoryNameDisplay: "name",
    profilePhotoPath: null,
    homeCity: "SF",
    role: "member",
    is747: false,
    bio: "hi",
    socialMedia: { instagram: "ada" },
    showSocialsInDirectory: true,
    ...over,
  });

  it("returns detail with socials + camp-year history when the member allows socials", async () => {
    mockLimit.mockResolvedValueOnce([memberRow({})]);
    mockOrderBy.mockResolvedValue([{ year: 2024 }, { year: 2026 }]);
    const d = await getDirectoryMemberDetail("org-1", "m1", ANNUAL_2031);
    expect(d?.socialMedia).toEqual({ instagram: "ada" });
    expect(d?.bio).toBe("hi");
    expect(d?.yearsAttended).toEqual([2024, 2026]);
    expect(d).not.toHaveProperty("arrivalDate");
    expect(mockCampYearFindFirst).not.toHaveBeenCalled();
    const history = rendered(mockWhere.mock.calls[mockWhere.mock.calls.length - 2][0]);
    expect(history.params).toEqual(["m1", "org-1", "attending", new Date().getUTCFullYear()]);
    expect(history.sql).toContain('"member_camp_years"."year" <=');
    const teams = rendered(mockWhere.mock.calls[mockWhere.mock.calls.length - 1][0]);
    expect(teams.params).toContain(2031);
  });

  it("sanitizes socials — trims, drops non-string/empty, and skips unsafe keys", async () => {
    // JSON.parse gives a real own "__proto__" key (as jsonb from the db would).
    const rawSocials = JSON.parse(
      '{"instagram":"  ada  ","twitter":42,"tiktok":"  ","facebook":"fb","__proto__":"evil"}',
    );
    mockLimit.mockResolvedValueOnce([memberRow({ socialMedia: rawSocials })]);
    mockOrderBy.mockResolvedValue([]);
    const d = await getDirectoryMemberDetail("org-1", "m1", ANNUAL_2031);
    expect(d?.socialMedia).toEqual({ instagram: "ada", facebook: "fb" }); // trimmed + filtered
    expect(Object.keys(d?.socialMedia ?? {})).not.toContain("__proto__");
  });

  it("nulls socials when the member hides them (showSocialsInDirectory=false)", async () => {
    mockLimit.mockResolvedValueOnce([memberRow({ showSocialsInDirectory: false })]);
    mockOrderBy.mockResolvedValue([]);
    const d = await getDirectoryMemberDetail("org-1", "m1", ANNUAL_2031);
    expect(d?.socialMedia).toBeNull();
  });

  it("returns null for a non-directory member", async () => {
    mockLimit.mockResolvedValueOnce([]);
    const d = await getDirectoryMemberDetail("org-1", "nope", ANNUAL_2031);
    expect(d).toBeNull();
    expect(mockOrderBy).not.toHaveBeenCalled();
  });
});

describe("getMemberProfileForSupabaseUser", () => {
  const supabaseUserId = "11111111-1111-4111-8111-111111111111";
  const orgId = "22222222-2222-4222-8222-222222222222";

  beforeEach(() => {
    mockFindFirst.mockReset();
  });

  it("returns id, role and status for the user's profile in the org", async () => {
    mockFindFirst.mockResolvedValue({ id: "profile-1", role: "member", status: "active" });

    const result = await getMemberProfileForSupabaseUser(supabaseUserId, orgId);

    expect(result).toEqual({ id: "profile-1", role: "member", status: "active" });
    expect(mockFindFirst).toHaveBeenCalledTimes(1);
    const arg = mockFindFirst.mock.calls[0][0] as { columns: Record<string, boolean>; where: SQL };
    expect(arg.columns).toEqual({ id: true, role: true, status: true });
    // The lookup must be scoped by BOTH the Supabase user and the org — a user
    // can hold a profile in several orgs, and the org comes from the API key.
    const { sql, params } = rendered(arg.where);
    expect(sql).toContain("supabase_user_id");
    expect(sql).toContain("org_id");
    expect(params).toEqual([supabaseUserId, orgId]);
  });

  it("returns null when the user has no profile in that org", async () => {
    mockFindFirst.mockResolvedValue(undefined);

    await expect(getMemberProfileForSupabaseUser(supabaseUserId, orgId)).resolves.toBeNull();
  });
});
