import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Tier 1 coverage (PLA-211): teams are admin sub-roles (privilege) and these
 * actions run on `dbAdmin`, which bypasses RLS. Every mutation must carry an
 * explicit `orgId` predicate — a caller-supplied row id alone would let a portal
 * admin mutate another camp's row. The drizzle conditions are mocked into
 * inspectable objects so the org predicate is asserted, not assumed.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  conditions?: Condition[];
}

const h = vi.hoisted(() => {
  const state = {
    teamResults: [] as unknown[],
    profileResults: [] as unknown[],
    teamQueries: [] as unknown[],
    profileQueries: [] as unknown[],
  };
  const mockInsertValues = vi.fn();
  const mockUpdateWhere = vi.fn();
  const mockUpdateSet = vi.fn(() => ({ where: mockUpdateWhere }));
  const mockDeleteWhere = vi.fn();
  return {
    state,
    mockInsertValues,
    mockUpdateSet,
    mockUpdateWhere,
    mockDeleteWhere,
    mockRequireAdminContext: vi.fn(),
    mockSettingsTeams: vi.fn(),
  };
});

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  isNull: (left: unknown): Condition => ({ type: "isNull", left }),
}));

const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string | symbol) => {
        if (typeof prop !== "string" || prop === "__esModule") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy(
            { __table: prop },
            { get: (_t, col: string | symbol) => (col === "__table" ? prop : `${prop}.${String(col)}`) },
          );
        }
        return target[prop];
      },
      has: () => true,
    }),
);

vi.mock("@playa-os/db/schema", () => schema);

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    insert: () => ({ values: h.mockInsertValues }),
    update: () => ({ set: h.mockUpdateSet }),
    delete: () => ({ where: h.mockDeleteWhere }),
    query: {
      adminTeams: {
        findFirst: (args: { where: unknown }) => {
          h.state.teamQueries.push(args.where);
          return Promise.resolve(h.state.teamResults.shift() ?? null);
        },
      },
      profiles: {
        findFirst: (args: { where: unknown }) => {
          h.state.profileQueries.push(args.where);
          return Promise.resolve(h.state.profileResults.shift() ?? null);
        },
      },
    },
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { settingsTeams: h.mockSettingsTeams } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { addTeamMember, createTeam, deleteTeam, removeTeamMember, updateTeam, updateTeamMemberRole } from "./actions";

/** Bound right-hand values in a condition tree, so scoping can be asserted. */
function boundValues(condition: unknown, out: unknown[] = []): unknown[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and") for (const sub of c.conditions ?? []) boundValues(sub, out);
  else if (c.type === "eq") out.push(c.right);
  return out;
}

/** Left-hand column names in a condition tree. */
function leftColumns(condition: unknown, out: unknown[] = []): unknown[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and") for (const sub of c.conditions ?? []) leftColumns(sub, out);
  else out.push(c.left);
  return out;
}

function teamForm(overrides: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.set("name", overrides.name ?? "Build Crew");
  if (overrides.description !== undefined) fd.set("description", overrides.description);
  if (overrides.responsibilities !== undefined) fd.set("responsibilities", overrides.responsibilities);
  fd.set("year", overrides.year ?? "2026");
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.state.teamResults.length = 0;
  h.state.profileResults.length = 0;
  h.state.teamQueries.length = 0;
  h.state.profileQueries.length = 0;
  h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
  h.mockUpdateSet.mockReturnValue({ where: h.mockUpdateWhere });
  h.mockUpdateWhere.mockResolvedValue(undefined);
  h.mockDeleteWhere.mockResolvedValue(undefined);
  h.state.teamResults.push({ id: "team-1" });
  h.state.profileResults.push({ id: "user-9" });
});

describe("createTeam", () => {
  it("stamps orgId from the session and invalidates", async () => {
    const result = await createTeam(teamForm());

    expect(result.success).toBe(true);
    expect(h.mockInsertValues).toHaveBeenCalledWith({
      name: "Build Crew",
      description: null,
      responsibilities: null,
      year: 2026,
      orgId: "org-1",
    });
    expect(h.mockSettingsTeams).toHaveBeenCalledOnce();
  });

  it("maps missing optional fields to null and parses year", async () => {
    await createTeam(teamForm({ description: "DPW", responsibilities: "Moop", year: "2025" }));
    expect(h.mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ description: "DPW", responsibilities: "Moop", year: 2025 }),
    );
  });

  it("fails FORBIDDEN and writes nothing when the caller is not an admin", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());

    const result = await createTeam(teamForm());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("FORBIDDEN");
    expect(h.mockInsertValues).not.toHaveBeenCalled();
    expect(h.mockSettingsTeams).not.toHaveBeenCalled();
  });
});

describe("updateTeam", () => {
  it("scopes the update to the team id AND the session org", async () => {
    const result = await updateTeam("team-1", teamForm({ name: "Kitchen" }));

    expect(result.success).toBe(true);
    expect(boundValues(h.mockUpdateWhere.mock.calls[0][0])).toEqual(expect.arrayContaining(["team-1", "org-1"]));
    expect(leftColumns(h.mockUpdateWhere.mock.calls[0][0])).toEqual(
      expect.arrayContaining(["adminTeams.id", "adminTeams.orgId"]),
    );
    expect(h.mockSettingsTeams).toHaveBeenCalledOnce();
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    const result = await updateTeam("team-1", teamForm());
    expect(result.success).toBe(false);
    expect(h.mockUpdateWhere).not.toHaveBeenCalled();
  });
});

describe("deleteTeam", () => {
  it("scopes the delete to the team id AND the session org", async () => {
    const result = await deleteTeam("team-1");

    expect(result.success).toBe(true);
    expect(boundValues(h.mockDeleteWhere.mock.calls[0][0])).toEqual(expect.arrayContaining(["team-1", "org-1"]));
    expect(h.mockSettingsTeams).toHaveBeenCalledOnce();
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    const result = await deleteTeam("team-1");
    expect(result.success).toBe(false);
    expect(h.mockDeleteWhere).not.toHaveBeenCalled();
  });
});

describe("addTeamMember", () => {
  it("verifies the team and member belong to the org, then stamps orgId", async () => {
    const result = await addTeamMember("team-1", "user-9", "");

    expect(result.success).toBe(true);
    expect(boundValues(h.state.teamQueries[0])).toEqual(expect.arrayContaining(["team-1", "org-1"]));
    expect(boundValues(h.state.profileQueries[0])).toEqual(expect.arrayContaining(["user-9", "org-1"]));
    expect(h.mockInsertValues).toHaveBeenCalledWith({
      teamId: "team-1",
      userId: "user-9",
      role: "member",
      orgId: "org-1",
    });
  });

  it("keeps an explicit role", async () => {
    await addTeamMember("team-1", "user-9", "lead");
    expect(h.mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ role: "lead" }));
  });

  it("rejects a team from another org without inserting", async () => {
    h.state.teamResults.length = 0; // team lookup returns nothing

    const result = await addTeamMember("foreign-team", "user-9", "lead");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
    expect(h.mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects a member from another org without inserting", async () => {
    h.state.profileResults.length = 0; // member lookup returns nothing

    const result = await addTeamMember("team-1", "foreign-user", "lead");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
    expect(h.mockInsertValues).not.toHaveBeenCalled();
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    const result = await addTeamMember("team-1", "user-9", "lead");
    expect(result.success).toBe(false);
    expect(h.mockInsertValues).not.toHaveBeenCalled();
  });
});

describe("removeTeamMember", () => {
  it("scopes the delete to the member id AND the session org", async () => {
    const result = await removeTeamMember("member-1");
    expect(result.success).toBe(true);
    expect(boundValues(h.mockDeleteWhere.mock.calls[0][0])).toEqual(expect.arrayContaining(["member-1", "org-1"]));
    expect(h.mockSettingsTeams).toHaveBeenCalledOnce();
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    const result = await removeTeamMember("member-1");
    expect(result.success).toBe(false);
    expect(h.mockDeleteWhere).not.toHaveBeenCalled();
  });
});

describe("updateTeamMemberRole", () => {
  it("scopes the update to the member id AND the session org", async () => {
    const result = await updateTeamMemberRole("member-1", "lead");
    expect(result.success).toBe(true);
    expect(h.mockUpdateSet).toHaveBeenCalledWith({ role: "lead" });
    expect(boundValues(h.mockUpdateWhere.mock.calls[0][0])).toEqual(expect.arrayContaining(["member-1", "org-1"]));
    expect(h.mockSettingsTeams).toHaveBeenCalledOnce();
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    const result = await updateTeamMemberRole("member-1", "lead");
    expect(result.success).toBe(false);
    expect(h.mockUpdateWhere).not.toHaveBeenCalled();
  });
});
