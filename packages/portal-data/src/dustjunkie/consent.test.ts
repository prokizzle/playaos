import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  selectWhere: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  insertValues: vi.fn(),
  rows: [] as unknown[],
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: () => ({
        where: (w: unknown) => {
          mocks.selectWhere(w);
          return {
            orderBy: (o: unknown) => {
              mocks.orderBy(o);
              return { limit: (n: unknown) => mocks.limit(n).then(() => mocks.rows) };
            },
          };
        },
      }),
    }),
    insert: () => ({
      values: (v: unknown) => {
        mocks.insertValues(v);
        return { returning: () => Promise.resolve([{ id: "c-1" }]) };
      },
    }),
  },
}));

import { findRecentBikeRentalConsent, hashWaiverText, recordBikeRentalConsent } from "./consent";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rows = [];
});

describe("hashWaiverText", () => {
  it("is a deterministic sha256 hex digest", () => {
    const hash = hashWaiverText("some waiver text");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashWaiverText("some waiver text")).toBe(hash);
    expect(hashWaiverText("different text")).not.toBe(hash);
  });
});

describe("findRecentBikeRentalConsent", () => {
  it("returns null when there is no recent row", async () => {
    mocks.rows = [];
    mocks.limit.mockResolvedValue(undefined);
    await expect(findRecentBikeRentalConsent("org-1", "p-1", "Model", "pedal_bike")).resolves.toBeNull();
    expect(mocks.orderBy).toHaveBeenCalled();
    expect(mocks.limit).toHaveBeenCalledWith(1);
  });

  it("returns the most recent matching row", async () => {
    const row = {
      id: "c-1",
      dustjunkieRequestId: "req-1",
      waiverVersion: "2026-v1",
      bikeModel: "Model",
      bikeType: "pedal_bike",
      createdAt: new Date().toISOString(),
    };
    mocks.rows = [row];
    mocks.limit.mockResolvedValue(undefined);
    await expect(findRecentBikeRentalConsent("org-1", "p-1", "Model", "pedal_bike")).resolves.toEqual(row);
  });

  it("reads through the given transaction when one is passed (PLA-1205 advisory-lock fix)", async () => {
    const txSelectWhere = vi.fn().mockReturnValue({
      orderBy: () => ({ limit: () => Promise.resolve([]) }),
    });
    const tx = { select: () => ({ from: () => ({ where: txSelectWhere }) }) } as unknown as Parameters<
      typeof findRecentBikeRentalConsent
    >[4];
    await findRecentBikeRentalConsent("org-1", "p-1", "Model", "pedal_bike", tx);
    expect(txSelectWhere).toHaveBeenCalledTimes(1);
    expect(mocks.selectWhere).not.toHaveBeenCalled();
  });
});

describe("recordBikeRentalConsent", () => {
  it("hashes the waiver text and inserts the consent row", async () => {
    await expect(
      recordBikeRentalConsent({
        orgId: "org-1",
        profileId: "p-1",
        dustjunkieRequestId: "req-1",
        waiverVersion: "2026-v1",
        waiverText: "waiver body",
        agreementCheckboxes: { "box-1": true },
        bikeModel: "Model",
        bikeType: "pedal_bike",
      }),
    ).resolves.toBe("c-1");
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        profileId: "p-1",
        dustjunkieRequestId: "req-1",
        waiverVersion: "2026-v1",
        waiverTextHash: hashWaiverText("waiver body"),
        agreementCheckboxes: { "box-1": true },
        bikeModel: "Model",
        bikeType: "pedal_bike",
      }),
    );
  });

  it("writes through the given transaction when one is passed", async () => {
    const txInsertValues = vi.fn().mockReturnValue({ returning: () => Promise.resolve([{ id: "c-1" }]) });
    const tx = { insert: () => ({ values: txInsertValues }) } as unknown as Parameters<
      typeof recordBikeRentalConsent
    >[1];
    await recordBikeRentalConsent(
      {
        orgId: "org-1",
        profileId: "p-1",
        dustjunkieRequestId: null,
        waiverVersion: "2026-v1",
        waiverText: "waiver body",
        agreementCheckboxes: { "box-1": true },
        bikeModel: "Model",
        bikeType: "pedal_bike",
      },
      tx,
    );
    expect(txInsertValues).toHaveBeenCalledTimes(1);
    expect(mocks.insertValues).not.toHaveBeenCalled();
  });
});
