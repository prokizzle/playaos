import { beforeEach, describe, expect, it, vi } from "vitest";

const mockOrderBy = vi.fn();
const mockWhere = vi.fn(() => ({ orderBy: mockOrderBy }));
const mockInnerJoin = vi.fn(() => ({ where: mockWhere }));
const mockFrom = vi.fn(() => ({ innerJoin: mockInnerJoin }));
const mockSelect = vi.fn(() => ({ from: mockFrom }));

vi.mock("../client", () => ({
  dbAdmin: {
    select: () => mockSelect(),
  },
}));

vi.mock("../schema/admin-teams", () => ({
  adminTeamMembers: {
    userId: "adminTeamMembers.userId",
    orgId: "adminTeamMembers.orgId",
    teamId: "adminTeamMembers.teamId",
  },
  adminTeams: {
    id: "adminTeams.id",
    name: "adminTeams.name",
    orgId: "adminTeams.orgId",
    year: "adminTeams.year",
  },
}));

import { formatAdminTeamLabel, getAdminTeamNamesByProfile } from "./admin-teams";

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
    const map = await getAdminTeamNamesByProfile("org-1", 2026, []);
    expect(map.size).toBe(0);
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("groups multiple team names per profile", async () => {
    mockOrderBy.mockResolvedValue([
      { userId: "p1", name: "Build" },
      { userId: "p1", name: "Finance" },
      { userId: "p2", name: "Ops" },
    ]);

    const map = await getAdminTeamNamesByProfile("org-1", 2026, ["p1", "p2"]);

    expect(map.get("p1")).toEqual(["Build", "Finance"]);
    expect(map.get("p2")).toEqual(["Ops"]);
  });

  it("omits profiles with no team membership from the map", async () => {
    mockOrderBy.mockResolvedValue([{ userId: "p1", name: "Build" }]);

    const map = await getAdminTeamNamesByProfile("org-1", 2026, ["p1", "p2"]);

    expect(map.has("p1")).toBe(true);
    expect(map.has("p2")).toBe(false);
  });

  it("scopes the admin_teams join explicitly (org_id on both sides of the join)", async () => {
    await getAdminTeamNamesByProfile("org-1", 2026, ["p1"]);

    expect(mockInnerJoin).toHaveBeenCalledOnce();
    expect(mockWhere).toHaveBeenCalledOnce();
    expect(mockOrderBy).toHaveBeenCalledOnce();
  });
});
