import { adminTeamMembers, adminTeams } from "@playa-os/db/schema";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * Admin teams actions (PLA-211, ADR-132). Teams are admin sub-roles (privilege) and these actions
 * run on `dbAdmin`, which bypasses RLS. High-risk paths:
 * - every action is full-admin gated (delegated admins are refused, matching the page), then
 *   re-authorizes the scope token the page rendered with the caller's raw actor;
 * - createTeam files the team under the scope (eventId + year), never a forged `year` form field;
 * - every by-id write carries the org AND the scope predicate, so an event-A token cannot reach a
 *   team or membership of event B (or of the annual path); a miss is NOT_FOUND. Membership writes
 *   carry the scope inside the write's own WHERE (a scoped team subquery), not a prior lookup;
 * - an archived event is read-only.
 * Where clauses are rendered with PgDialect so the real predicate is asserted.
 */

interface SelectEntry {
  table?: unknown;
  joins: { table: unknown; on: unknown }[];
  where?: unknown;
}

interface MutationEntry {
  op: "update" | "delete";
  table: unknown;
  set?: unknown;
  where?: unknown;
}

const db = vi.hoisted(() => ({
  lookupResult: [] as unknown[],
  returningResult: [] as unknown[],
  profileResult: null as unknown,
  selects: [] as SelectEntry[],
  mutations: [] as MutationEntry[],
  inserted: [] as { table: unknown; values: unknown }[],
  profileWheres: [] as unknown[],
}));

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockRequireFullAdminContext: vi.fn(),
  mockRequireOrgContext: vi.fn(),
  mockResolveScope: vi.fn(),
  mockSettingsTeams: vi.fn(),
}));

vi.mock("@playa-os/db/client", async () => {
  const { sql } = await import("drizzle-orm");
  const schema = await import("@playa-os/db/schema");
  function mutation(op: MutationEntry["op"], table: unknown) {
    const entry: MutationEntry = { op, table };
    const chain = {
      set(values: unknown) {
        entry.set = values;
        return chain;
      },
      where(where: unknown) {
        entry.where = where;
        db.mutations.push(entry);
        return chain;
      },
      returning: async () => db.returningResult,
      // biome-ignore lint/suspicious/noThenProperty: membership writes await the builder directly.
      then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) {
        return Promise.resolve(undefined).then(resolve, reject);
      },
    };
    return chain;
  }
  return {
    dbAdmin: {
      select: () => {
        const entry: SelectEntry = { joins: [] };
        db.selects.push(entry);
        const chain = {
          from(table: unknown) {
            entry.table = table;
            return chain;
          },
          innerJoin(table: unknown, on: unknown) {
            entry.joins.push({ table, on });
            return chain;
          },
          where(where: unknown) {
            entry.where = where;
            return chain;
          },
          limit: async () => db.lookupResult,
          // Lets a select used as a subquery (`inArray(col, dbAdmin.select()...)`) render with PgDialect.
          getSQL: () =>
            sql`select ${schema.adminTeams.id} from ${entry.table as typeof schema.adminTeams} where ${entry.where}`,
        };
        return chain;
      },
      insert: (table: unknown) => ({
        values: async (values: unknown) => {
          db.inserted.push({ table, values });
        },
      }),
      update: (table: unknown) => mutation("update", table),
      delete: (table: unknown) => mutation("delete", table),
      query: {
        profiles: {
          findFirst: async ({ where }: { where: unknown }) => {
            db.profileWheres.push(where);
            return db.profileResult;
          },
        },
      },
    },
  };
});

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
  requireFullAdminContext: h.mockRequireFullAdminContext,
  requireOrgContext: h.mockRequireOrgContext,
}));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: h.mockResolveScope }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { settingsTeams: h.mockSettingsTeams } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

const { EventReadOnlyError, ForbiddenError } = await import("@playa-os/portal-infra/errors/errors");
const { addTeamMember, createTeam, deleteTeam, removeTeamMember, updateTeam, updateTeamMemberRole } = await import(
  "./actions"
);

const ADMIN = { orgId: "org-1", profileId: "admin-1", role: "admin" };
const EVENT_A = eventScopeFixture({ id: "event-a" }, 2027);

const dialect = new PgDialect();
function toQuery(where: unknown) {
  const query = dialect.sqlToQuery(where as SQL);
  return { sql: query.sql.replace(/\s+/g, " "), params: query.params };
}

/** The event-A scope predicate as it renders inside a larger where clause. */
const EVENT_A_PREDICATE = /"admin_teams"\."event_id" = \$\d+ or \("admin_teams"\."event_id" is null and exists \(/;

function teamForm(overrides: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.set("name", overrides.name ?? "Build Crew");
  if (overrides.description !== undefined) fd.set("description", overrides.description);
  if (overrides.responsibilities !== undefined) fd.set("responsibilities", overrides.responsibilities);
  if (overrides.year !== undefined) fd.set("year", overrides.year);
  return fd;
}

beforeEach(() => {
  h.mockRequireAdminContext.mockReset();
  h.mockRequireFullAdminContext.mockReset();
  h.mockRequireOrgContext.mockReset();
  h.mockResolveScope.mockReset();
  h.mockSettingsTeams.mockReset();
  h.mockRequireAdminContext.mockResolvedValue(ADMIN);
  // Mirrors packages/portal-auth/src/context.ts requireFullAdminContext: requireAdminContext, then
  // refuse any role other than admin|super_admin (delegated admins included).
  h.mockRequireFullAdminContext.mockImplementation(async () => {
    const ctx = await h.mockRequireAdminContext();
    if (ctx.role !== "admin" && ctx.role !== "super_admin") throw new ForbiddenError();
    return ctx;
  });
  h.mockRequireOrgContext.mockResolvedValue(ADMIN);
  h.mockResolveScope.mockResolvedValue(EVENT_A);
  db.lookupResult = [{ id: "row-1" }];
  db.returningResult = [{ id: "team-1" }];
  db.profileResult = { id: "user-9" };
  db.selects.length = 0;
  db.mutations.length = 0;
  db.inserted.length = 0;
  db.profileWheres.length = 0;
});

describe("createTeam", () => {
  it("files the team under the event-A token's event and year, ignoring a forged year field", async () => {
    const result = await createTeam("event-a", teamForm({ year: "1999" }));

    expect(result.success).toBe(true);
    expect(h.mockResolveScope).toHaveBeenCalledWith(ADMIN, "event-a", "manage");
    expect(db.inserted).toEqual([
      {
        table: adminTeams,
        values: {
          name: "Build Crew",
          description: null,
          responsibilities: null,
          eventId: "event-a",
          year: 2027,
          orgId: "org-1",
        },
      },
    ]);
    expect(h.mockSettingsTeams).toHaveBeenCalledOnce();
  });

  it("files an annual-path team with no event and the scope's year", async () => {
    h.mockResolveScope.mockResolvedValue({ kind: "annual", year: 2026 });

    await createTeam("annual:2026", teamForm({ description: "DPW", responsibilities: "Moop", year: "2031" }));

    expect(db.inserted[0]?.values).toEqual(
      expect.objectContaining({ description: "DPW", responsibilities: "Moop", eventId: null, year: 2026 }),
    );
  });

  it("passes the caller's raw actor to the scope resolver, never an elevated one", async () => {
    const superAdmin = { orgId: "org-1", profileId: "super-1", role: "super_admin" };
    h.mockRequireAdminContext.mockResolvedValue(superAdmin);

    await createTeam("event-a", teamForm());

    expect(h.mockRequireFullAdminContext).toHaveBeenCalledOnce();
    expect(h.mockResolveScope).toHaveBeenCalledWith(superAdmin, "event-a", "manage");
  });

  it("fails FORBIDDEN and writes nothing when the caller is not an admin", async () => {
    h.mockRequireAdminContext.mockRejectedValue(new ForbiddenError());

    const result = await createTeam("event-a", teamForm());

    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(h.mockResolveScope).not.toHaveBeenCalled();
    expect(db.inserted).toEqual([]);
    expect(h.mockSettingsTeams).not.toHaveBeenCalled();
  });

  it("fails FORBIDDEN and writes nothing when the token no longer resolves", async () => {
    h.mockResolveScope.mockRejectedValue(new ForbiddenError("Event is not available"));

    const result = await createTeam("event-gone", teamForm());

    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(db.inserted).toEqual([]);
  });
});

describe("delegated admins are refused (teams are full-admin only, like the page)", () => {
  const DELEGATE = { orgId: "org-1", profileId: "delegate-1", role: "member", adminRoles: ["finance"] };

  it.each([
    ["createTeam", () => createTeam("event-a", teamForm())],
    ["deleteTeam", () => deleteTeam("event-a", "team-1")],
    ["addTeamMember", () => addTeamMember("event-a", "team-1", "user-9", "lead")],
  ])("%s refuses a delegate with no scope, read or write", async (_name, run) => {
    // requireAdminContext admits the delegate; the full-admin gate must still refuse it.
    h.mockRequireAdminContext.mockResolvedValue(DELEGATE);

    const result = await run();

    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(h.mockResolveScope).not.toHaveBeenCalled();
    expect(db.selects).toEqual([]);
    expect(db.profileWheres).toEqual([]);
    expect(db.mutations).toEqual([]);
    expect(db.inserted).toEqual([]);
    expect(h.mockSettingsTeams).not.toHaveBeenCalled();
  });
});

describe("archived events are read-only", () => {
  it.each([
    ["createTeam", () => createTeam("event-a", teamForm())],
    ["updateTeam", () => updateTeam("event-a", "team-1", teamForm())],
    ["deleteTeam", () => deleteTeam("event-a", "team-1")],
    ["addTeamMember", () => addTeamMember("event-a", "team-1", "user-9", "lead")],
    ["removeTeamMember", () => removeTeamMember("event-a", "member-1")],
    ["updateTeamMemberRole", () => updateTeamMemberRole("event-a", "member-1", "lead")],
  ])("%s resolves with write access and refuses an archived event before any read or write", async (_name, run) => {
    h.mockResolveScope.mockRejectedValue(new EventReadOnlyError());

    const result = await run();

    expect(result).toEqual({ success: false, error: EventReadOnlyError.MESSAGE, code: "EVENT_READ_ONLY" });
    // No access option: the resolver's default write access is what refuses the archived event.
    expect(h.mockResolveScope).toHaveBeenCalledWith(expect.anything(), "event-a", "manage");
    expect(db.selects).toEqual([]);
    expect(db.mutations).toEqual([]);
    expect(db.inserted).toEqual([]);
    expect(h.mockSettingsTeams).not.toHaveBeenCalled();
  });
});

describe("updateTeam", () => {
  it("scopes the update to the team id, the session org and the event-A teams", async () => {
    const result = await updateTeam("event-a", "team-1", teamForm({ name: "Kitchen" }));

    expect(result.success).toBe(true);
    const [mutation] = db.mutations;
    expect(mutation).toMatchObject({
      op: "update",
      table: adminTeams,
      set: { name: "Kitchen", description: null, responsibilities: null },
    });
    const { sql, params } = toQuery(mutation?.where);
    expect(sql).toContain('"admin_teams"."id" = $1 and "admin_teams"."org_id" = $2');
    expect(sql).toMatch(EVENT_A_PREDICATE);
    expect(params).toEqual(["team-1", "org-1", "event-a", "org-1", "event-a"]);
    expect(h.mockSettingsTeams).toHaveBeenCalledOnce();
  });

  it("is NOT_FOUND for a team outside the rendered scope", async () => {
    db.returningResult = [];

    const result = await updateTeam("event-a", "team-of-b", teamForm());

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(h.mockSettingsTeams).not.toHaveBeenCalled();
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValue(new ForbiddenError());
    const result = await updateTeam("event-a", "team-1", teamForm());
    expect(result.success).toBe(false);
    expect(db.mutations).toEqual([]);
  });
});

describe("deleteTeam", () => {
  it("scopes the delete to the team id, the session org and the annual year's teams", async () => {
    h.mockResolveScope.mockResolvedValue({ kind: "annual", year: 2026 });

    const result = await deleteTeam("annual:2026", "team-1");

    expect(result.success).toBe(true);
    const [mutation] = db.mutations;
    expect(mutation).toMatchObject({ op: "delete", table: adminTeams });
    expect(toQuery(mutation?.where)).toEqual({
      sql: '("admin_teams"."id" = $1 and "admin_teams"."org_id" = $2 and ("admin_teams"."event_id" is null and "admin_teams"."year" = $3))',
      params: ["team-1", "org-1", 2026],
    });
    expect(h.mockSettingsTeams).toHaveBeenCalledOnce();
  });

  it("is NOT_FOUND for a team outside the rendered scope", async () => {
    db.returningResult = [];

    const result = await deleteTeam("event-a", "team-of-b");

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(h.mockSettingsTeams).not.toHaveBeenCalled();
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValue(new ForbiddenError());
    const result = await deleteTeam("event-a", "team-1");
    expect(result.success).toBe(false);
    expect(db.mutations).toEqual([]);
  });
});

describe("addTeamMember", () => {
  it("verifies the team is in the org and scope and the member in the org, then stamps orgId", async () => {
    const result = await addTeamMember("event-a", "team-1", "user-9", "");

    expect(result.success).toBe(true);
    const [lookup] = db.selects;
    expect(lookup?.table).toBe(adminTeams);
    const { sql, params } = toQuery(lookup?.where);
    expect(sql).toContain('"admin_teams"."id" = $1 and "admin_teams"."org_id" = $2');
    expect(sql).toMatch(EVENT_A_PREDICATE);
    expect(params).toEqual(["team-1", "org-1", "event-a", "org-1", "event-a"]);
    expect(toQuery(db.profileWheres[0])).toEqual({
      sql: '("profiles"."id" = $1 and "profiles"."org_id" = $2)',
      params: ["user-9", "org-1"],
    });
    expect(db.inserted).toEqual([
      { table: adminTeamMembers, values: { teamId: "team-1", userId: "user-9", role: "member", orgId: "org-1" } },
    ]);
  });

  it("keeps an explicit role", async () => {
    await addTeamMember("event-a", "team-1", "user-9", "lead");
    expect(db.inserted[0]?.values).toEqual(expect.objectContaining({ role: "lead" }));
  });

  it("is NOT_FOUND for a team outside the org or rendered scope, without inserting", async () => {
    db.lookupResult = [];

    const result = await addTeamMember("event-a", "team-of-b", "user-9", "lead");

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(db.profileWheres).toEqual([]);
    expect(db.inserted).toEqual([]);
  });

  it("is NOT_FOUND for a member from another org, without inserting", async () => {
    db.profileResult = undefined;

    const result = await addTeamMember("event-a", "team-1", "foreign-user", "lead");

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(db.inserted).toEqual([]);
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValue(new ForbiddenError());
    const result = await addTeamMember("event-a", "team-1", "user-9", "lead");
    expect(result.success).toBe(false);
    expect(db.inserted).toEqual([]);
  });
});

/**
 * The membership write's own WHERE: id + org, and the team inside a subquery of the session org's
 * teams in the rendered scope. No separate lookup runs before the write.
 */
function expectScopedMembershipWrite(memberId: string) {
  expect(db.mutations).toHaveLength(1);
  const [subquery] = db.selects;
  expect(db.selects).toHaveLength(1);
  expect(subquery?.table).toBe(adminTeams);
  expect(subquery?.joins).toEqual([]);
  const { sql, params } = toQuery(db.mutations[0]?.where);
  expect(sql).toContain(
    '("admin_team_members"."id" = $1 and "admin_team_members"."org_id" = $2 and "admin_team_members"."team_id" in (select "admin_teams"."id" from "admin_teams" where ("admin_teams"."org_id" = $3 and ',
  );
  expect(sql).toMatch(EVENT_A_PREDICATE);
  expect(params).toEqual([memberId, "org-1", "org-1", "event-a", "org-1", "event-a"]);
}

describe("removeTeamMember", () => {
  it("deletes the membership with the org and the scoped team subquery in the delete itself", async () => {
    const result = await removeTeamMember("event-a", "member-1");

    expect(result.success).toBe(true);
    expect(db.mutations[0]).toMatchObject({ op: "delete", table: adminTeamMembers });
    expectScopedMembershipWrite("member-1");
    expect(h.mockSettingsTeams).toHaveBeenCalledOnce();
  });

  it("is NOT_FOUND when the scoped delete matches no row, with no other write", async () => {
    db.returningResult = [];

    const result = await removeTeamMember("event-a", "member-of-b");

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(db.mutations).toHaveLength(1);
    expect(db.inserted).toEqual([]);
    expect(h.mockSettingsTeams).not.toHaveBeenCalled();
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValue(new ForbiddenError());
    const result = await removeTeamMember("event-a", "member-1");
    expect(result.success).toBe(false);
    expect(db.selects).toEqual([]);
    expect(db.mutations).toEqual([]);
  });
});

describe("updateTeamMemberRole", () => {
  it("updates the membership with the org and the scoped team subquery in the update itself", async () => {
    const result = await updateTeamMemberRole("event-a", "member-1", "lead");

    expect(result.success).toBe(true);
    expect(db.mutations[0]).toMatchObject({ op: "update", table: adminTeamMembers, set: { role: "lead" } });
    expectScopedMembershipWrite("member-1");
    expect(h.mockSettingsTeams).toHaveBeenCalledOnce();
  });

  it("pins the annual path's subquery to the year's unclaimed teams", async () => {
    h.mockResolveScope.mockResolvedValue({ kind: "annual", year: 2026 });

    await updateTeamMemberRole("annual:2026", "member-1", "lead");

    expect(toQuery(db.mutations[0]?.where)).toEqual({
      sql: '("admin_team_members"."id" = $1 and "admin_team_members"."org_id" = $2 and "admin_team_members"."team_id" in (select "admin_teams"."id" from "admin_teams" where ("admin_teams"."org_id" = $3 and ("admin_teams"."event_id" is null and "admin_teams"."year" = $4))))',
      params: ["member-1", "org-1", "org-1", 2026],
    });
  });

  it("is NOT_FOUND when the scoped update matches no row, with no other write", async () => {
    db.returningResult = [];

    const result = await updateTeamMemberRole("event-a", "member-of-b", "lead");

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(db.mutations).toHaveLength(1);
    expect(db.inserted).toEqual([]);
    expect(h.mockSettingsTeams).not.toHaveBeenCalled();
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValue(new ForbiddenError());
    const result = await updateTeamMemberRole("event-a", "member-1", "lead");
    expect(result.success).toBe(false);
    expect(db.mutations).toEqual([]);
  });
});
