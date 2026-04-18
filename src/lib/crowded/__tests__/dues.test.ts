import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSelectWhere = vi.hoisted(() => vi.fn());
const mockInsertReturning = vi.hoisted(() => vi.fn());
const mockUpdateWhere = vi.hoisted(() => vi.fn());
const mockInsertValues = vi.hoisted(() => vi.fn());
const mockCreateCollection = vi.hoisted(() => vi.fn());

vi.mock("@/lib/drizzle", () => ({
  db: {
    select: () => ({ from: () => ({ where: mockSelectWhere }) }),
    insert: () => ({ values: mockInsertValues }),
    update: () => ({ set: () => ({ where: mockUpdateWhere }) }),
  },
}));

vi.mock("../client", () => ({
  getCrowdedClient: () => ({ createCollection: mockCreateCollection }),
}));

vi.mock("@/lib/auth/clerk", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "user-1",
    userId: "user-1",
    clerkUserId: "clerk-1",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@camp.com",
  }),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

import { createDuesCollection } from "../dues";

describe("createDuesCollection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("creates collection in DB and Crowded, returns collection id", async () => {
    const mockOrg = { id: "org-1", crowdedChapterId: "ch-1", crowdedStatus: "active", financialProvider: "crowded" };
    mockSelectWhere.mockResolvedValue([mockOrg]);
    mockInsertValues.mockReturnValue({ returning: mockInsertReturning });
    mockInsertReturning.mockResolvedValue([{ id: "coll-local-1" }]);
    mockCreateCollection.mockResolvedValue({ id: "crowded-coll-1", title: "2026 Camp Dues" });

    const result = await createDuesCollection({ title: "2026 Camp Dues", campYear: 2026 });

    expect(result.collectionId).toBe("coll-local-1");
    expect(mockCreateCollection).toHaveBeenCalledWith("ch-1", expect.objectContaining({ title: "2026 Camp Dues" }));
  });

  it("throws if org not configured for Crowded", async () => {
    mockSelectWhere.mockResolvedValue([
      { id: "org-1", financialProvider: "givebutter", crowdedChapterId: null, crowdedStatus: null },
    ]);

    await expect(createDuesCollection({ title: "2026 Dues", campYear: 2026 })).rejects.toThrow(
      "Crowded banking not active",
    );
  });
});
