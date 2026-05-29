import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.fn();
const mockFindMany = vi.fn();
const mockGroupBy = vi.fn();
const mockWhere = vi.fn(() => ({ groupBy: () => mockGroupBy() }));
const mockFrom = vi.fn(() => ({ where: () => mockWhere() }));
const mockSelect = vi.fn(() => ({ from: () => mockFrom() }));

vi.mock("../client", () => ({
  db: {
    query: {
      profiles: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
    },
    select: () => mockSelect(),
  },
}));

import {
  countProfilesByRoleAndStatus,
  getProfileByEmail,
  getProfileById,
  getProfileIdBySupabaseUser,
  listProfiles,
} from "./profiles";

describe("profile queries", () => {
  beforeEach(() => {
    mockFindFirst.mockReset();
    mockFindMany.mockReset();
    mockSelect.mockReset();
    mockFrom.mockReset();
    mockWhere.mockReset();
    mockGroupBy.mockReset();
    mockGroupBy.mockResolvedValue([{ role: "member", status: "active", count: 3 }]);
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
