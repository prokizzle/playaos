import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod/v4";

const mockGetPlatformUser = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    id: "00000000-0000-4000-8000-000000000010",
    email: "owner@example.com",
    firstName: "Test",
    lastName: "Owner",
  }),
);
const mockIsPlatformStaff = vi.hoisted(() => vi.fn().mockResolvedValue(true));
const mockFindFirst = vi.hoisted(() => vi.fn().mockResolvedValue(null));
const mockInsertReturning = vi.hoisted(() => vi.fn().mockResolvedValue([{ id: "org-1", slug: "waffles" }]));
const mockCountWhere = vi.hoisted(() => vi.fn().mockResolvedValue([{ count: 0 }]));
const mockSeedOrgAbilities = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockProfileOnConflict = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockTransaction = vi.hoisted(() => vi.fn());
const mockValues = vi.hoisted(() => vi.fn());

vi.mock("@/lib/platform-auth", () => ({
  getPlatformUser: mockGetPlatformUser,
}));

vi.mock("@playa-os/db", () => {
  const insert = vi.fn((table) => ({
    values: mockValues.mockImplementation((values) => ({
      returning: () => {
        mockInsertReturning(table, values);
        return Promise.resolve([{ id: "org-1", slug: values.slug }]);
      },
      onConflictDoNothing: () => {
        mockProfileOnConflict(table, values);
        return Promise.resolve(undefined);
      },
    })),
  }));
  const dbMock = {
    query: { organizations: { findFirst: mockFindFirst } },
    insert,
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: mockCountWhere,
      })),
    })),
    transaction: mockTransaction,
  };
  mockTransaction.mockImplementation((cb: (tx: typeof dbMock) => Promise<unknown>) => cb(dbMock));
  return {
    isPlatformStaff: mockIsPlatformStaff,
    dbAdmin: dbMock,
    insertOrgSchema: {
      pick: () => ({
        extend: (ext: Record<string, z.ZodTypeAny>) => z.object(ext),
      }),
    },
    organizations: {
      slug: "organizations.slug",
      ownerSupabaseUserId: "organizations.ownerSupabaseUserId",
    },
    profiles: {},
    campKeys: {},
    seedDefaultChecklist: vi.fn(),
  };
});

vi.mock("@playa-os/casl", () => ({
  buildPresetFeatures: vi.fn().mockReturnValue({ rules: [] }),
  seedOrgAbilities: mockSeedOrgAbilities,
}));

const { createOrg } = await import("./actions");

function validFormData(overrides?: Record<string, string>): FormData {
  const fd = new FormData();
  fd.set("name", "Waffles Camp");
  fd.set("slug", "waffles");
  fd.set("preset", "theme_camp");
  if (overrides) {
    for (const [key, value] of Object.entries(overrides)) fd.set(key, value);
  }
  return fd;
}

describe("createOrg", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPlatformUser.mockResolvedValue({
      id: "00000000-0000-4000-8000-000000000010",
      email: "owner@example.com",
      firstName: "Test",
      lastName: "Owner",
    });
    mockIsPlatformStaff.mockResolvedValue(true);
    mockFindFirst.mockResolvedValue(null);
    mockCountWhere.mockResolvedValue([{ count: 0 }]);
  });

  it("rejects a non-staff user and writes nothing (org provisioning is staff-only, ADR-137)", async () => {
    mockIsPlatformStaff.mockResolvedValueOnce(false);
    const result = await createOrg(validFormData());

    expect(result).toEqual({ success: false, error: "Forbidden" });
    expect(mockIsPlatformStaff).toHaveBeenCalledWith("00000000-0000-4000-8000-000000000010");
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockValues).not.toHaveBeenCalled();
  });

  it("checks staff status before touching the database for slug availability", async () => {
    mockIsPlatformStaff.mockResolvedValueOnce(false);
    await createOrg(validFormData());
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("lets platform staff provision more than one org", async () => {
    mockCountWhere.mockResolvedValue([{ count: 5 }]);
    const result = await createOrg(validFormData({ slug: "sixth-camp" }));
    expect(result).toEqual({ success: true, slug: "sixth-camp" });
  });

  it("creates org and owner profile from Supabase user context", async () => {
    const result = await createOrg(validFormData());

    expect(result).toEqual({ success: true, slug: "waffles" });
    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Waffles Camp",
        slug: "waffles",
        ownerSupabaseUserId: "00000000-0000-4000-8000-000000000010",
      }),
    );
    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({
        supabaseUserId: "00000000-0000-4000-8000-000000000010",
        email: "owner@example.com",
        role: "super_admin",
        status: "active",
      }),
    );
    expect(mockSeedOrgAbilities).toHaveBeenCalledWith("org-1", expect.anything());
  });

  it("returns error when not authenticated", async () => {
    mockGetPlatformUser.mockResolvedValueOnce(null);
    const result = await createOrg(validFormData());
    expect(result).toEqual({ success: false, error: "Not authenticated" });
  });

  it("rejects reserved slugs", async () => {
    const result = await createOrg(validFormData({ slug: "app" }));
    expect(result.success).toBe(false);
  });

  it("rejects a name that reads as PlayaOS", async () => {
    const result = await createOrg(validFormData({ name: "Playa OS" }));
    expect(result).toEqual({ success: false, error: expect.stringContaining("PlayaOS") });
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("returns error when slug is already taken", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "existing-org" });
    const result = await createOrg(validFormData());
    expect(result.success).toBe(false);
  });

  it("accepts the nonprofit preset", async () => {
    const result = await createOrg(validFormData({ preset: "nonprofit" }));
    expect(result).toEqual({ success: true, slug: "waffles" });
  });

  it("returns error for invalid schema", async () => {
    const result = await createOrg(validFormData({ name: "X" }));
    expect(result.success).toBe(false);
  });

  it("returns provisioning error when transaction fails", async () => {
    mockTransaction.mockRejectedValueOnce(new Error("db down"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {
      // silence expected ops log
    });

    const result = await createOrg(validFormData());

    expect(result.success).toBe(false);
    expect(consoleError).toHaveBeenCalledWith("[createOrg]", "provisioning failed", expect.any(Error));
    consoleError.mockRestore();
  });
});
