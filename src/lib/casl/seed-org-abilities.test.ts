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

  it("inserts abilities for all 5 default roles", async () => {
    await seedOrgAbilities("org-123");
    // 5 roles: super_admin, admin, member, applicant, content_editor
    expect(mockInsert).toHaveBeenCalledTimes(5);
    expect(mockValues).toHaveBeenCalledTimes(5);
  });

  it("includes orgId on every batch", async () => {
    await seedOrgAbilities("org-123");
    const allBatches = mockValues.mock.calls.map((c) => c[0] as Array<{ orgId: string; role: string }>);
    for (const batch of allBatches) {
      expect(batch.every((r) => r.orgId === "org-123")).toBe(true);
    }
  });

  it("seeds super_admin role with manage/all", async () => {
    await seedOrgAbilities("org-123");
    const allBatches = mockValues.mock.calls.map(
      (c) => c[0] as Array<{ role: string; action: string; subject: string }>,
    );
    const superAdminBatch = allBatches.find((b) => b[0].role === "super_admin");
    expect(superAdminBatch).toBeDefined();
    expect(superAdminBatch?.[0]).toMatchObject({ action: "manage", subject: "all" });
  });

  it("seeds content_editor role with OrgContent ability", async () => {
    await seedOrgAbilities("org-123");
    const allBatches = mockValues.mock.calls.map(
      (c) => c[0] as Array<{ role: string; action: string; subject: string }>,
    );
    const contentEditorBatch = allBatches.find((b) => b[0].role === "content_editor");
    expect(contentEditorBatch).toBeDefined();
    expect(contentEditorBatch?.some((r) => r.subject === "OrgContent")).toBe(true);
  });
});
