import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../shared/camp-year.js", () => ({
  upsertCampYear: vi.fn().mockResolvedValue(undefined),
  getActiveCampYear: vi.fn().mockResolvedValue(2026),
}));

vi.mock("@playa-os/db", () => ({
  PlanLimitError: class extends Error {},
  runWithCapGate: vi.fn(),
  runWithOrgLock: vi.fn(),
  checkPlanLimit: vi.fn(),
  statusCountsAgainstMemberCap: vi.fn(),
  statusCountsAgainstAdminCap: vi.fn(),
  profiles: {},
  applications: {},
  memberCampYears: {},
  profileEditLogs: {},
  shiftSignups: {},
}));

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    eq: vi.fn(),
    and: vi.fn(),
    or: vi.fn(),
    ne: vi.fn(),
    ilike: vi.fn(),
    desc: vi.fn(),
    count: vi.fn(() => Symbol.for("count")),
    inArray: vi.fn(),
    sql: actual.sql,
  };
});

import { memberCampYears, profiles } from "@playa-os/db";

import type { TRPCContext } from "../../context";
import { profilesRouter } from "../profiles";

const ORG_ID = "org-list-1";

function withAdminRoleQuery(db: unknown): TRPCContext["dbAdmin"] {
  return {
    ...(db as object),
    query: {
      profiles: {
        findFirst: vi.fn().mockResolvedValue({ role: "admin" }),
      },
    },
  } as unknown as TRPCContext["dbAdmin"];
}

function makeAdminCtx(db: unknown): TRPCContext {
  return {
    dbAdmin: withAdminRoleQuery(db),
    user: { sub: "user-1", email: "admin@test.com", role: "admin", profileId: "caller-1" },
    orgId: ORG_ID,
    profileId: "caller-1",
  };
}

function makeMemberCtx(db: unknown, profileId: string): TRPCContext {
  return {
    dbAdmin: db as TRPCContext["dbAdmin"],
    user: { sub: "user-1", email: "member@test.com", role: "member", profileId },
    orgId: ORG_ID,
    profileId,
  };
}

function listRowsLimitChain(rows: unknown[]) {
  return {
    limit: vi.fn(() => ({
      offset: vi.fn(() => Promise.resolve(rows)),
    })),
  };
}

function listRowsDataChain(rows: unknown[]) {
  return {
    orderBy: vi.fn(() => listRowsLimitChain(rows)),
  };
}

function listWhereResultForListQuery(isCount: boolean, rows: unknown[], totalCount: number) {
  if (isCount) {
    return Promise.resolve([{ count: totalCount }]);
  }
  return listRowsDataChain(rows);
}

function makeListMockDb(rows: unknown[], totalCount: number) {
  return {
    select: vi.fn((fields?: unknown) => {
      const isCount = typeof fields === "object" && fields != null && "count" in fields;
      return {
        from: vi.fn(() => ({
          where: vi.fn(() => listWhereResultForListQuery(isCount, rows, totalCount)),
        })),
      };
    }),
  };
}

function getByIdLimitResult(profile: unknown) {
  if (profile == null) {
    return Promise.resolve([]);
  }
  return Promise.resolve([profile]);
}

function getByIdWhereLayer(profile: unknown) {
  return () => ({
    limit: vi.fn(() => getByIdLimitResult(profile)),
  });
}

function getByIdFromLayer(profile: unknown) {
  return () => ({
    where: vi.fn(getByIdWhereLayer(profile)),
  });
}

function getByIdSelectLayer(profile: unknown) {
  return () => ({
    from: vi.fn(getByIdFromLayer(profile)),
  });
}

function makeGetByIdMockDb(profile: unknown) {
  return {
    select: vi.fn(getByIdSelectLayer(profile)),
  };
}

function emptyEditHistoryLimit() {
  return Promise.resolve([]);
}

function emptyEditHistoryOrderBy() {
  return {
    limit: vi.fn(emptyEditHistoryLimit),
  };
}

function emptyEditHistoryWhere() {
  return {
    orderBy: vi.fn(emptyEditHistoryOrderBy),
  };
}

function emptyEditHistoryFrom() {
  return {
    where: vi.fn(emptyEditHistoryWhere),
  };
}

function emptyEditHistorySelect() {
  return {
    from: vi.fn(emptyEditHistoryFrom),
  };
}

function makeEmptyEditHistoryDb() {
  return {
    select: vi.fn(emptyEditHistorySelect),
  };
}

function editHistoryLimitForLogs(logs: Array<Record<string, unknown>>) {
  return vi.fn(() => Promise.resolve(logs));
}

function editHistoryOrderByForLogs(logs: Array<Record<string, unknown>>) {
  return vi.fn(() => ({ limit: editHistoryLimitForLogs(logs) }));
}

function editHistoryFirstWherePayload(logs: Array<Record<string, unknown>>) {
  return { orderBy: editHistoryOrderByForLogs(logs) };
}

function makeEditHistoryWithEditorsDb(logs: Array<Record<string, unknown>>, editors: Array<Record<string, unknown>>) {
  let whereCall = 0;
  const onWhere = () => {
    whereCall++;
    if (whereCall === 1) {
      return editHistoryFirstWherePayload(logs);
    }
    return Promise.resolve(editors);
  };
  return {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(onWhere),
      })),
    })),
  };
}

function deleteSelectLimitResolved(rows: unknown) {
  return () => ({
    limit: vi.fn(() => Promise.resolve(rows)),
  });
}

function deleteSelectWhereFound() {
  return () => ({
    where: vi.fn(deleteSelectLimitResolved([{ id: "p-del" }])),
  });
}

function deleteSelectWhereMissing() {
  return () => ({
    where: vi.fn(deleteSelectLimitResolved([])),
  });
}

function makeDeleteFoundDb(mockDeleteWhere: ReturnType<typeof vi.fn>) {
  return {
    select: vi.fn(() => ({
      from: vi.fn(deleteSelectWhereFound()),
    })),
    delete: vi.fn(() => ({
      where: mockDeleteWhere,
    })),
  };
}

function makeDeleteMissingDb() {
  return {
    select: vi.fn(() => ({
      from: vi.fn(deleteSelectWhereMissing()),
    })),
    delete: vi.fn(() => ({ where: vi.fn() })),
  };
}

function updateFullSelectLimit(before: Record<string, unknown>) {
  return () => ({
    limit: vi.fn(() => Promise.resolve([before])),
  });
}

function updateFullFromLayer(before: Record<string, unknown>) {
  return () => ({
    where: vi.fn(updateFullSelectLimit(before)),
  });
}

function updateFullSelectLayer(before: Record<string, unknown>) {
  return () => ({
    from: vi.fn(updateFullFromLayer(before)),
  });
}

function makeUpdateFullDb(
  before: Record<string, unknown>,
  mockUpdateWhere: ReturnType<typeof vi.fn>,
  mockInsertValues: ReturnType<typeof vi.fn>,
) {
  return {
    select: vi.fn(updateFullSelectLayer(before)),
    update: vi.fn(() => ({
      set: vi.fn(() => ({ where: mockUpdateWhere })),
    })),
    insert: vi.fn(() => ({
      values: mockInsertValues,
    })),
  };
}

function getSelfProfileAfterWhere(options: Pick<GetSelfDbMockOptions, "profile">) {
  return () => ({
    limit: vi.fn(() => Promise.resolve(options.profile ? [options.profile] : [])),
  });
}

function getSelfCampYearAfterWhere(options: Pick<GetSelfDbMockOptions, "campYear">) {
  return () => ({
    limit: vi.fn(() => Promise.resolve(options.campYear ? [options.campYear] : [])),
  });
}

function getSelfYearsOrderByInner(years: Array<{ year: number }>) {
  return () => Promise.resolve(years);
}

function getSelfYearsWhere(years: Array<{ year: number }>) {
  return () => ({
    orderBy: vi.fn(getSelfYearsOrderByInner(years)),
  });
}

interface GetSelfDbMockOptions {
  table: unknown;
  profile: Record<string, unknown> | null;
  campYear: Record<string, unknown> | null;
  years: Array<{ year: number }>;
}

function getSelfFromHandler(fields: unknown, options: GetSelfDbMockOptions) {
  if (options.table === profiles) {
    return {
      where: vi.fn(getSelfProfileAfterWhere(options)),
    };
  }
  if (options.table === memberCampYears) {
    const isYearList =
      typeof fields === "object" && fields != null && "year" in fields && Object.keys(fields).length === 1;
    if (isYearList) {
      return {
        where: vi.fn(getSelfYearsWhere(options.years)),
      };
    }
    return {
      where: vi.fn(getSelfCampYearAfterWhere(options)),
    };
  }
  throw new Error("unexpected table in makeGetSelfDb");
}

function makeGetSelfSelectHandler(options: Omit<GetSelfDbMockOptions, "table">) {
  return (_fields?: unknown) => ({
    from: vi.fn((table: unknown) =>
      getSelfFromHandler(_fields, {
        table,
        profile: options.profile,
        campYear: options.campYear,
        years: options.years,
      }),
    ),
  });
}

function makeGetSelfDb(options: Omit<GetSelfDbMockOptions, "table">) {
  return {
    select: vi.fn(makeGetSelfSelectHandler(options)),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("profilesRouter.list", () => {
  const sampleRow = {
    id: "p1",
    name: "Ada",
    email: "ada@example.com",
    phone: null,
    role: "member",
    status: "active",
    adminRoles: null,
    invitedAt: null,
    createdAt: new Date("2026-01-01"),
  };

  it("returns paginated rows and total count", async () => {
    const db = makeListMockDb([sampleRow], 99);
    const result = await profilesRouter.createCaller(makeAdminCtx(db)).list({ page: 1, pageSize: 10 });

    expect(result.data).toEqual([sampleRow]);
    expect(result.total).toBe(99);
  });

  it("applies role filter when role is not all", async () => {
    const db = makeListMockDb([], 0);
    await profilesRouter.createCaller(makeAdminCtx(db)).list({ role: "admin" });
    expect(db.select).toHaveBeenCalled();
  });

  it("applies status filter when status is not all", async () => {
    const db = makeListMockDb([], 0);
    await profilesRouter.createCaller(makeAdminCtx(db)).list({ status: "pending" });
    expect(db.select).toHaveBeenCalled();
  });

  it("applies search filter when search is set", async () => {
    const db = makeListMockDb([], 0);
    await profilesRouter.createCaller(makeAdminCtx(db)).list({ search: "ada" });
    expect(db.select).toHaveBeenCalled();
  });

  it("treats optional input as empty filters with default pagination", async () => {
    const db = makeListMockDb([sampleRow], 1);
    const result = await profilesRouter.createCaller(makeAdminCtx(db)).list();
    expect(result.total).toBe(1);
  });
});

describe("profilesRouter.getById", () => {
  it("returns a profile row when found", async () => {
    const profile = { id: "p2", orgId: ORG_ID, email: "b@x.com" };
    const db = makeGetByIdMockDb(profile);
    const row = await profilesRouter.createCaller(makeAdminCtx(db)).getById({ profileId: "p2" });
    expect(row).toEqual(profile);
  });

  it("returns null when not found", async () => {
    const db = makeGetByIdMockDb(null);
    const row = await profilesRouter.createCaller(makeAdminCtx(db)).getById({
      profileId: "missing",
    });
    expect(row).toBeNull();
  });
});

describe("profilesRouter.updateAdminRoles", () => {
  it("updates admin_roles for a profile", async () => {
    const mockWhere = vi.fn().mockResolvedValue(undefined);
    const db = {
      update: vi.fn(() => ({
        set: vi.fn(() => ({ where: mockWhere })),
      })),
    };
    await profilesRouter.createCaller(makeAdminCtx(db)).updateAdminRoles({ profileId: "p1", adminRoles: ["kitchen"] });
    expect(db.update).toHaveBeenCalled();
    expect(mockWhere).toHaveBeenCalled();
  });
});

describe("profilesRouter.updatePartial with data", () => {
  it("writes first_name, last_name, and phone when provided", async () => {
    const mockWhere = vi.fn().mockResolvedValue(undefined);
    const db = {
      update: vi.fn(() => ({
        set: vi.fn(() => ({ where: mockWhere })),
      })),
    };
    await profilesRouter.createCaller(makeAdminCtx(db)).updatePartial({
      profileId: "p1",
      data: { first_name: "Pat", last_name: "Lee", phone: "+15550101" },
    });
    expect(db.update).toHaveBeenCalled();
    expect(mockWhere).toHaveBeenCalled();
  });
});

describe("profilesRouter.getEditHistory", () => {
  it("returns empty array when there are no edit logs", async () => {
    const db = makeEmptyEditHistoryDb();
    const rows = await profilesRouter.createCaller(makeAdminCtx(db)).getEditHistory({ profileId: "p1" });
    expect(rows).toEqual([]);
  });

  it("maps editor display names from profile rows", async () => {
    const createdAt = new Date("2026-03-01");
    const logs = [
      {
        id: "log-1",
        editorUserId: "editor-1",
        changes: { first_name: { from: "A", to: "B" } },
        createdAt,
      },
    ];
    const editors = [{ id: "editor-1", name: "Editor One" }];
    const db = makeEditHistoryWithEditorsDb(logs, editors);

    const rows = await profilesRouter.createCaller(makeAdminCtx(db)).getEditHistory({ profileId: "p1" });

    expect(rows).toHaveLength(1);
    expect(rows[0]?.editorName).toBe("Editor One");
    expect(rows[0]?.changes).toEqual(logs[0]?.changes);
  });
});

describe("profilesRouter.delete", () => {
  it("deletes related rows and profile when found", async () => {
    const mockDeleteWhere = vi.fn().mockResolvedValue(undefined);
    const db = makeDeleteFoundDb(mockDeleteWhere);

    await profilesRouter.createCaller(makeAdminCtx(db)).delete({ profileId: "p-del" });

    expect(db.delete).toHaveBeenCalledTimes(3);
    expect(mockDeleteWhere).toHaveBeenCalled();
  });

  it("throws when profile is missing", async () => {
    const db = makeDeleteMissingDb();

    await expect(profilesRouter.createCaller(makeAdminCtx(db)).delete({ profileId: "nope" })).rejects.toThrow(
      /Profile not found/,
    );
    expect(db.delete).not.toHaveBeenCalled();
  });
});

describe("profilesRouter.updateFull", () => {
  it("updates profile, upserts camp year, and records edit log when before snapshot exists", async () => {
    const before = {
      id: "p-full",
      firstName: "Old",
      lastName: "Name",
      phone: null,
      playaName: null,
      emergencyContactName: null,
      emergencyContactRelationship: null,
      emergencyContactPhone: null,
      birthday: null,
      dietaryRestrictions: [],
      otherAllergies: null,
      hasEpipen: false,
      tshirtSize: null,
      adminTitle: null,
      bio: null,
      referredByUserId: null,
      socialMedia: null,
      showSocialsInDirectory: false,
      directoryNameDisplay: "name",
      teamInterests: [],
      homeCity: null,
    };

    const mockUpdateWhere = vi.fn().mockResolvedValue(undefined);
    const mockInsertValues = vi.fn(() => Promise.resolve(undefined));

    const db = makeUpdateFullDb(before, mockUpdateWhere, mockInsertValues);

    await profilesRouter.createCaller(makeAdminCtx(db)).updateFull({
      profileId: "p-full",
      data: {
        first_name: "New",
        last_name: "Name",
      },
    });

    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalled();
  });
});

describe("profilesRouter.getSelf", () => {
  it("returns null when profile row is missing", async () => {
    const db = makeGetSelfDb({ profile: null, campYear: null, years: [] });
    const row = await profilesRouter.createCaller(makeMemberCtx(db, "p-x")).getSelf();
    expect(row).toBeNull();
  });

  it("merges camp year, attendance, and years attended", async () => {
    const db = makeGetSelfDb({
      profile: { id: "p-y", firstName: "Sam", orgId: ORG_ID },
      campYear: { attendanceResponse: "attending" },
      years: [{ year: 2024 }, { year: 2025 }],
    });
    const row = await profilesRouter.createCaller(makeMemberCtx(db, "p-y")).getSelf();
    expect(row).toMatchObject({
      firstName: "Sam",
      attendance_response: "attending",
      is_attending_this_year: true,
      years_attended: [2024, 2025],
    });
  });
});

describe("profilesRouter.updateSelf", () => {
  it("rejects when profile id is missing from context", async () => {
    const db = { select: vi.fn(), update: vi.fn() };
    const ctx: TRPCContext = {
      dbAdmin: db as unknown as TRPCContext["dbAdmin"],
      user: { sub: "u", email: "x@x.com", role: "member", profileId: null },
      orgId: ORG_ID,
      profileId: null,
    };
    await expect(
      profilesRouter.createCaller(ctx).updateSelf({ first_name: "A", last_name: "B" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("updates profile and upserts camp year for caller", async () => {
    const mockWhere = vi.fn().mockResolvedValue(undefined);
    const db = {
      update: vi.fn(() => ({
        set: vi.fn(() => ({ where: mockWhere })),
      })),
    };

    await profilesRouter.createCaller(makeMemberCtx(db, "p-self")).updateSelf({
      first_name: "A",
      last_name: "B",
    });

    expect(db.update).toHaveBeenCalled();
    expect(mockWhere).toHaveBeenCalled();
  });
});
