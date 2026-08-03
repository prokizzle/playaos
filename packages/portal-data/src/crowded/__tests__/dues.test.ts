import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSelectWhere = vi.hoisted(() => vi.fn());
const mockInsertReturning = vi.hoisted(() => vi.fn());
const mockUpdateWhere = vi.hoisted(() => vi.fn());
const mockInsertValues = vi.hoisted(() => vi.fn());
const mockCreateCollection = vi.hoisted(() => vi.fn());
const mockCreateIntent = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({ from: () => ({ where: mockSelectWhere }) }),
    insert: () => ({
      values: (row: Record<string, unknown>) => {
        if ("paymentStatus" in row) {
          return Promise.resolve();
        }
        return mockInsertValues(row);
      },
    }),
    update: () => ({ set: () => ({ where: mockUpdateWhere }) }),
  },
}));

vi.mock("../client", () => ({
  getCrowdedClient: () => ({ createCollection: mockCreateCollection, createIntent: mockCreateIntent }),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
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

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

import { createDuesCollection, createIntentsForCollection } from "../dues";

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
    expect(mockInsertValues).toHaveBeenCalledWith({
      orgId: "org-1",
      title: "2026 Camp Dues",
      campYear: 2026,
      status: "draft",
    });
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

  it("throws if org row missing", async () => {
    mockSelectWhere.mockResolvedValue([]);
    await expect(createDuesCollection({ title: "Dues", campYear: 2026 })).rejects.toThrow("Org not found");
  });

  it("throws if insert returns no collection row", async () => {
    const mockOrg = { id: "org-1", crowdedChapterId: "ch-1", crowdedStatus: "active", financialProvider: "crowded" };
    mockSelectWhere.mockResolvedValue([mockOrg]);
    mockInsertValues.mockReturnValue({ returning: mockInsertReturning });
    mockInsertReturning.mockResolvedValue([]);

    await expect(createDuesCollection({ title: "Dues", campYear: 2026 })).rejects.toThrow(
      "Failed to insert dues collection",
    );
  });

  it("still returns local collection when Crowded createCollection fails", async () => {
    const mockOrg = { id: "org-1", crowdedChapterId: "ch-1", crowdedStatus: "active", financialProvider: "crowded" };
    mockSelectWhere.mockResolvedValue([mockOrg]);
    mockInsertValues.mockReturnValue({ returning: mockInsertReturning });
    mockInsertReturning.mockResolvedValue([{ id: "coll-local-2" }]);
    mockCreateCollection.mockRejectedValue(new Error("Crowded down"));

    const result = await createDuesCollection({ title: "2026 Dues", campYear: 2026 });
    expect(result).toEqual({ collectionId: "coll-local-2", crowdedCollectionId: null });
  });
});

describe("createIntentsForCollection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws when org or collection missing Crowded ids", async () => {
    mockSelectWhere
      .mockResolvedValueOnce([{ id: "org-1", crowdedChapterId: null }])
      .mockResolvedValueOnce([{ id: "c1", crowdedCollectionId: null, orgId: "org-1" }]);

    await expect(
      createIntentsForCollection({
        orgId: "org-1",
        collectionId: "c1",
        amountsByProfileId: { "p-1": 500 },
        successUrl: "https://ok",
        failureUrl: "https://no",
      }),
    ).rejects.toThrow("Org or collection not configured for Crowded");
  });

  it("creates intents and payment rows for eligible members", async () => {
    mockSelectWhere
      .mockResolvedValueOnce([{ id: "org-1", crowdedChapterId: "ch-1" }])
      .mockResolvedValueOnce([{ id: "coll-1", crowdedCollectionId: "cc-1", orgId: "org-1" }])
      .mockResolvedValueOnce([{ id: "prof-1", crowdedContactId: "ct-1" }]);

    mockCreateIntent.mockResolvedValue({ id: "intent-99", paymentUrl: "https://pay.example" });

    await createIntentsForCollection({
      orgId: "org-1",
      collectionId: "coll-1",
      amountsByProfileId: { "prof-1": 2500 },
      successUrl: "https://ok",
      failureUrl: "https://no",
    });

    expect(mockCreateIntent).toHaveBeenCalledWith("ch-1", "cc-1", {
      contactId: "ct-1",
      requestedAmount: 2500,
      successUrl: "https://ok",
      failureUrl: "https://no",
    });
  });

  it("continues when createIntent fails for a later member", async () => {
    mockSelectWhere
      .mockResolvedValueOnce([{ id: "org-1", crowdedChapterId: "ch-1" }])
      .mockResolvedValueOnce([{ id: "coll-1", crowdedCollectionId: "cc-1", orgId: "org-1" }])
      .mockResolvedValueOnce([
        { id: "prof-1", crowdedContactId: "ct-1" },
        { id: "prof-2", crowdedContactId: "ct-2" },
      ]);

    mockCreateIntent
      .mockResolvedValueOnce({ id: "i1", paymentUrl: "https://a" })
      .mockRejectedValueOnce(new Error("Crowded intent failed"));

    await createIntentsForCollection({
      orgId: "org-1",
      collectionId: "coll-1",
      amountsByProfileId: { "prof-1": 100, "prof-2": 200 },
      successUrl: "https://ok",
      failureUrl: "https://no",
    });

    expect(mockCreateIntent).toHaveBeenCalledTimes(2);
  });
});
