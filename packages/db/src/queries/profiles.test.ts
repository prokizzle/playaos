import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.fn();
const mockFindMany = vi.fn();
const mockGroupBy = vi.fn();
const mockOrderBy = vi.fn();
const mockWhere = vi.fn(() => ({ groupBy: () => mockGroupBy(), orderBy: (...a: unknown[]) => mockOrderBy(...a) }));
const mockFrom = vi.fn(() => ({ where: (...a: unknown[]) => mockWhere(...a) }));
const mockSelect = vi.fn(() => ({ from: (...a: unknown[]) => mockFrom(...a) }));

vi.mock("../client", () => ({
  dbAdmin: {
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
  directoryDisplayName,
  getProfileByEmail,
  getProfileById,
  getProfileIdBySupabaseUser,
  listDirectoryProfiles,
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
    mockOrderBy.mockReset();
    mockGroupBy.mockResolvedValue([{ role: "member", status: "active", count: 3 }]);
    mockWhere.mockReturnValue({
      groupBy: (...a: unknown[]) => mockGroupBy(...a),
      orderBy: (...a: unknown[]) => mockOrderBy(...a),
    });
    mockFrom.mockReturnValue({ where: (...a: unknown[]) => mockWhere(...a) });
    mockSelect.mockReturnValue({ from: (...a: unknown[]) => mockFrom(...a) });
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
  it("returns the org's safe rows", async () => {
    const row = {
      id: "p1",
      name: "Ada Lovelace",
      playaName: null,
      directoryNameDisplay: "name",
      profilePhotoPath: null,
      homeCity: "SF",
      role: "member",
      adminTitle: null,
      is747: false,
    };
    mockOrderBy.mockResolvedValue([row]);
    const rows = await listDirectoryProfiles("org-1");
    expect(rows).toEqual([row]);
    expect(mockWhere).toHaveBeenCalled();
    expect(mockOrderBy).toHaveBeenCalled();
  });
});
