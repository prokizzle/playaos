import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.hoisted(() => vi.fn().mockResolvedValue(null));
const mockInsertReturning = vi.hoisted(() => vi.fn().mockResolvedValue([{ id: "org-1", slug: "waffles" }]));
const mockCountWhere = vi.hoisted(() => vi.fn().mockResolvedValue([{ count: 0 }]));
const mockValues = vi.hoisted(() => vi.fn());
const mockOnConflictDoNothing = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockGetPlatformUser = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    id: "00000000-0000-4000-8000-000000000010",
    email: "owner@example.com",
    firstName: "Test",
    lastName: "Owner",
  }),
);

vi.mock("@/lib/auth/platform", () => ({
  getPlatformUser: mockGetPlatformUser,
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: { organizations: { findFirst: mockFindFirst } },
    insert: vi.fn(() => ({
      values: mockValues.mockImplementation(() => ({
        returning: mockInsertReturning,
        onConflictDoNothing: mockOnConflictDoNothing,
      })),
    })),
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: mockCountWhere,
      })),
    })),
  },
}));

vi.mock("@/lib/casl/seed-org-abilities", () => ({
  seedOrgAbilities: vi.fn().mockResolvedValue(undefined),
}));

import { createOrg } from "./actions";

function validFormData(overrides?: Record<string, string>): FormData {
  const fd = new FormData();
  fd.set("name", "Waffles Camp");
  fd.set("slug", "waffles");
  fd.set("preset", "theme_camp");
  if (overrides) {
    for (const [k, v] of Object.entries(overrides)) fd.set(k, v);
  }
  return fd;
}

describe("createOrg", () => {
  beforeEach(() => vi.clearAllMocks());

  it("creates org and owner profile from Supabase user context", async () => {
    const result = await createOrg(validFormData());

    expect(result).toEqual({ success: true, slug: "waffles" });
    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerSupabaseUserId: "00000000-0000-4000-8000-000000000010",
        name: "Waffles Camp",
        slug: "waffles",
      }),
    );
    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({
        supabaseUserId: "00000000-0000-4000-8000-000000000010",
        email: "owner@example.com",
        firstName: "Test",
        lastName: "Owner",
        role: "super_admin",
      }),
    );
  });

  it("rejects reserved slugs", async () => {
    const result = await createOrg(validFormData({ slug: "app" }));
    expect(result.success).toBe(false);
  });

  it("returns error when slug is already taken", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "existing-org" });
    const result = await createOrg(validFormData());
    expect(result.success).toBe(false);
  });

  it("returns error for invalid schema", async () => {
    const result = await createOrg(validFormData({ name: "X" }));
    expect(result.success).toBe(false);
  });

  it("rejects when user already owns max orgs for plan", async () => {
    mockFindFirst.mockResolvedValueOnce(null);
    mockCountWhere.mockResolvedValueOnce([{ count: 1 }]);

    const result = await createOrg(validFormData({ slug: "another" }));
    expect(result.success).toBe(false);
  });

  it("returns error when not authenticated", async () => {
    mockGetPlatformUser.mockResolvedValueOnce(null);
    const result = await createOrg(validFormData());
    expect(result).toEqual({ success: false, error: "Not authenticated" });
  });

  it("returns error for invalid slug format", async () => {
    const result = await createOrg(validFormData({ slug: "Bad-Slug!" }));
    expect(result.success).toBe(false);
  });

  it("returns error for invalid preset value", async () => {
    const result = await createOrg(validFormData({ preset: "invalid_preset" }));
    expect(result.success).toBe(false);
  });

  it("handles orgCountRow being undefined", async () => {
    mockFindFirst.mockResolvedValueOnce(null);
    mockCountWhere.mockResolvedValueOnce([undefined]);

    const result = await createOrg(validFormData());
    expect(result).toEqual({ success: true, slug: "waffles" });
  });
});
