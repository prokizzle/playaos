import { describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.hoisted(() => vi.fn().mockResolvedValue(null)); // slug not taken
const mockInsertReturning = vi.hoisted(() => vi.fn().mockResolvedValue([{ id: "org-1", slug: "waffles" }]));
const mockCountWhere = vi.hoisted(() => vi.fn().mockResolvedValue([{ count: 0 }]));

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn().mockResolvedValue({ userId: "clerk-user-1" }),
  currentUser: vi.fn().mockResolvedValue({
    emailAddresses: [{ emailAddress: "owner@example.com" }],
    firstName: "Test",
    lastName: "Owner",
  }),
  clerkClient: vi.fn().mockResolvedValue({
    organizations: {
      createOrganization: vi.fn().mockResolvedValue({ id: "clerk-org-1" }),
    },
  }),
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: { organizations: { findFirst: mockFindFirst } },
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        returning: mockInsertReturning,
        onConflictDoNothing: vi.fn().mockResolvedValue(undefined),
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

describe("createOrg", () => {
  it("creates org and returns slug on success", async () => {
    const fd = new FormData();
    fd.set("name", "Waffles Camp");
    fd.set("slug", "waffles");
    fd.set("preset", "theme_camp");

    const result = await createOrg(fd);
    expect(result).toEqual({ success: true, slug: "waffles" });
  });

  it("rejects reserved slugs", async () => {
    const fd = new FormData();
    fd.set("name", "App Camp");
    fd.set("slug", "app");
    fd.set("preset", "theme_camp");

    const result = await createOrg(fd);
    expect(result.success).toBe(false);
  });

  it("returns error when slug is already taken", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "existing-org" });
    const fd = new FormData();
    fd.set("name", "My Camp");
    fd.set("slug", "waffles");
    fd.set("preset", "theme_camp");

    const result = await createOrg(fd);
    expect(result.success).toBe(false);
  });

  it("returns error for invalid schema", async () => {
    const fd = new FormData();
    fd.set("name", "X"); // too short (min 2)
    fd.set("slug", "waffles");
    fd.set("preset", "theme_camp");

    const result = await createOrg(fd);
    expect(result.success).toBe(false);
  });

  it("rejects when user already owns max orgs for plan", async () => {
    mockFindFirst.mockResolvedValueOnce(null); // slug not taken
    mockCountWhere.mockResolvedValueOnce([{ count: 1 }]); // already at limit

    const fd = new FormData();
    fd.set("name", "Another Camp");
    fd.set("slug", "another");
    fd.set("preset", "theme_camp");

    const result = await createOrg(fd);
    expect(result.success).toBe(false);
  });
});
