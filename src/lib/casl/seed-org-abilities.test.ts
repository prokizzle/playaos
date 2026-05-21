import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockValues, mockInsert } = vi.hoisted(() => {
  const mockValues = vi.fn().mockResolvedValue(undefined);
  const mockInsert = vi.fn().mockReturnValue({ values: mockValues });
  return { mockValues, mockInsert };
});

// seedOrgAbilities resolves through the @playa-os/casl shim, which
// imports db + orgAbilities from @playa-os/db directly — mocking the old
// @/lib/drizzle paths was dead weight after the shim landed.
vi.mock("@playa-os/db", () => ({
  db: { insert: mockInsert },
  orgAbilities: Symbol("orgAbilities"),
}));

import { seedOrgAbilities } from "./seed-org-abilities";

describe("seedOrgAbilities", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockValues.mockResolvedValue(undefined);
    mockInsert.mockReturnValue({ values: mockValues });
  });

  it("inserts all default-role abilities in a single batched insert", async () => {
    await seedOrgAbilities("org-123");
    // Single batched insert — covers all 5 roles in one round-trip to Postgres.
    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(mockValues).toHaveBeenCalledTimes(1);
  });

  it("includes orgId on every row", async () => {
    await seedOrgAbilities("org-123");
    const rows = mockValues.mock.calls[0]?.[0] as Array<{ orgId: string; role: string }>;
    expect(rows.every((r) => r.orgId === "org-123")).toBe(true);
  });

  it("covers all 5 default roles", async () => {
    await seedOrgAbilities("org-123");
    const rows = mockValues.mock.calls[0]?.[0] as Array<{ role: string }>;
    const roles = new Set(rows.map((r) => r.role));
    for (const expected of ["super_admin", "admin", "member", "applicant", "content_editor"]) {
      expect(roles.has(expected)).toBe(true);
    }
  });

  it("seeds super_admin role with manage/all", async () => {
    await seedOrgAbilities("org-123");
    const rows = mockValues.mock.calls[0]?.[0] as Array<{ role: string; action: string; subject: string }>;
    const superAdminRules = rows.filter((r) => r.role === "super_admin");
    expect(superAdminRules.length).toBeGreaterThan(0);
    expect(superAdminRules.some((r) => r.action === "manage" && r.subject === "all")).toBe(true);
  });

  it("seeds content_editor role with OrgContent ability", async () => {
    await seedOrgAbilities("org-123");
    const rows = mockValues.mock.calls[0]?.[0] as Array<{ role: string; subject: string }>;
    const contentEditorRules = rows.filter((r) => r.role === "content_editor");
    expect(contentEditorRules.some((r) => r.subject === "OrgContent")).toBe(true);
  });
});
