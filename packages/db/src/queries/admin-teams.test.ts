import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockOrderBy = vi.fn();
const mockWhere = vi.fn((_where: SQL) => ({ orderBy: mockOrderBy }));
const mockInnerJoin = vi.fn(() => ({ where: mockWhere }));
const mockFrom = vi.fn(() => ({ innerJoin: mockInnerJoin }));
const mockSelect = vi.fn(() => ({ from: mockFrom }));

vi.mock("../client", () => ({
  dbAdmin: {
    select: () => mockSelect(),
  },
}));

import { formatAdminTeamLabel, getAdminTeamNamesByProfile } from "./admin-teams";

const dialect = new PgDialect();
const ANNUAL_2026 = { kind: "annual", year: 2026 } as const;
const EVENT = { kind: "event", eventId: "ev-1" } as const;

function whereQuery() {
  return dialect.sqlToQuery(mockWhere.mock.calls[0][0]);
}

describe("formatAdminTeamLabel", () => {
  it("joins team names with commas", () => {
    expect(formatAdminTeamLabel(["Build", "Finance"])).toBe("Build, Finance");
  });

  it("returns null when no teams are assigned", () => {
    expect(formatAdminTeamLabel(undefined)).toBeNull();
    expect(formatAdminTeamLabel([])).toBeNull();
  });
});

describe("getAdminTeamNamesByProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOrderBy.mockResolvedValue([]);
    mockWhere.mockReturnValue({ orderBy: mockOrderBy });
    mockInnerJoin.mockReturnValue({ where: mockWhere });
    mockFrom.mockReturnValue({ innerJoin: mockInnerJoin });
    mockSelect.mockReturnValue({ from: mockFrom });
  });

  it("returns an empty map without querying when profileIds is empty", async () => {
    const map = await getAdminTeamNamesByProfile("org-1", ANNUAL_2026, []);
    expect(map.size).toBe(0);
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("groups multiple team names per profile", async () => {
    mockOrderBy.mockResolvedValue([
      { userId: "p1", name: "Build" },
      { userId: "p1", name: "Finance" },
      { userId: "p2", name: "Ops" },
    ]);

    const map = await getAdminTeamNamesByProfile("org-1", ANNUAL_2026, ["p1", "p2"]);

    expect(map.get("p1")).toEqual(["Build", "Finance"]);
    expect(map.get("p2")).toEqual(["Ops"]);
  });

  it("omits profiles with no team membership from the map", async () => {
    mockOrderBy.mockResolvedValue([{ userId: "p1", name: "Build" }]);

    const map = await getAdminTeamNamesByProfile("org-1", ANNUAL_2026, ["p1", "p2"]);

    expect(map.has("p1")).toBe(true);
    expect(map.has("p2")).toBe(false);
  });

  it("scopes the admin_teams join explicitly (org_id on both sides of the join)", async () => {
    await getAdminTeamNamesByProfile("org-1", ANNUAL_2026, ["p1"]);

    expect(mockInnerJoin).toHaveBeenCalledOnce();
    expect(mockWhere).toHaveBeenCalledOnce();
    expect(mockOrderBy).toHaveBeenCalledOnce();
  });

  it("reads the annual path as the year's event-less teams", async () => {
    await getAdminTeamNamesByProfile("org-1", ANNUAL_2026, ["p1"]);

    const { sql, params } = whereQuery();
    expect(sql).toContain('"admin_teams"."year" = $');
    expect(sql).toContain('"admin_teams"."event_id" is null');
    expect(params).toContain(2026);
  });

  it("reads the event path as the event's teams plus legacy teams of its provenance year, org-pinned", async () => {
    await getAdminTeamNamesByProfile("org-1", EVENT, ["p1"]);

    const sql = whereQuery().sql.replace(/\s+/g, " ");
    // Another event's teams (event_id set) never match; a year-keyed team matches only when the
    // event's camp-year provenance is that year.
    expect(sql).toContain('"admin_teams"."event_id" = $');
    expect(sql).toContain('("admin_teams"."event_id" is null and exists (');
    expect(sql).toMatch(/lcy\.org_id = \$\d+ and lcy\.event_id = \$\d+ and lcy\.source_year = "admin_teams"\."year"/);
    expect(whereQuery().params).toEqual(expect.arrayContaining(["org-1", "ev-1"]));
  });
});
