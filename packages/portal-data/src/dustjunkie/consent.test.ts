import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  selectWhere: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  insertValues: vi.fn(),
  updateSet: vi.fn(),
  updateWhere: vi.fn(),
  deleteWhere: vi.fn(),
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
    update: () => ({
      set: (values: unknown) => {
        mocks.updateSet(values);
        return { where: (w: unknown) => mocks.updateWhere(w) };
      },
    }),
    delete: () => ({
      where: (w: unknown) => mocks.deleteWhere(w),
    }),
  },
}));

import {
  deleteBikeRentalConsent,
  finalizeBikeRentalConsent,
  findRecentBikeRentalConsent,
  findRecentBikeRentalConsentByModel,
  hashWaiverText,
  recordBikeRentalConsent,
  waitForInFlightDuplicateRequestId,
} from "./consent";

const dialect = new PgDialect();
const render = (fragment: unknown) => dialect.sqlToQuery(fragment as SQL);

const consentRow = (overrides: Partial<{ id: string; dustjunkieRequestId: string | null }> = {}) => ({
  id: "c-1",
  dustjunkieRequestId: "req-1" as string | null,
  waiverVersion: "2026-v1",
  bikeModel: "Model",
  bikeType: "pedal_bike",
  createdAt: new Date().toISOString(),
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rows = [];
  mocks.limit.mockResolvedValue(undefined);
  mocks.updateWhere.mockResolvedValue(undefined);
  mocks.deleteWhere.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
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

describe("findRecentBikeRentalConsentByModel", () => {
  it("returns the most recent row for org + profile + model without requiring bikeType", async () => {
    const row = consentRow({ dustjunkieRequestId: "req-model-only" });
    mocks.rows = [row];
    await expect(findRecentBikeRentalConsentByModel("org-1", "p-1", "Model")).resolves.toEqual(row);

    expect(mocks.selectWhere).toHaveBeenCalledTimes(1);
    const where = render(mocks.selectWhere.mock.calls[0]?.[0]);
    expect(where.sql).toContain('"bike_rental_consents"."org_id"');
    expect(where.sql).toContain('"bike_rental_consents"."profile_id"');
    expect(where.sql).toContain('"bike_rental_consents"."bike_model"');
    expect(where.sql).not.toContain('"bike_rental_consents"."bike_type"');
    expect(where.params).toEqual(expect.arrayContaining(["org-1", "p-1", "Model"]));
    expect(where.params).not.toContain("pedal_bike");
  });

  it("reads through the given transaction when one is passed", async () => {
    const txSelectWhere = vi.fn().mockReturnValue({
      orderBy: () => ({ limit: () => Promise.resolve([]) }),
    });
    const tx = { select: () => ({ from: () => ({ where: txSelectWhere }) }) } as unknown as Parameters<
      typeof findRecentBikeRentalConsentByModel
    >[3];
    await findRecentBikeRentalConsentByModel("org-1", "p-1", "Model", tx);
    expect(txSelectWhere).toHaveBeenCalledTimes(1);
    expect(mocks.selectWhere).not.toHaveBeenCalled();
  });
});

describe("finalizeBikeRentalConsent", () => {
  it("updates dustjunkieRequestId on the consent row", async () => {
    await finalizeBikeRentalConsent("c-1", "req-final");
    expect(mocks.updateSet).toHaveBeenCalledWith({ dustjunkieRequestId: "req-final" });
    expect(mocks.updateWhere).toHaveBeenCalledTimes(1);
  });

  it("writes through the given transaction when one is passed", async () => {
    const txUpdateWhere = vi.fn();
    const tx = {
      update: () => ({ set: () => ({ where: txUpdateWhere }) }),
    } as unknown as Parameters<typeof finalizeBikeRentalConsent>[2];
    await finalizeBikeRentalConsent("c-1", "req-final", tx);
    expect(txUpdateWhere).toHaveBeenCalledTimes(1);
    expect(mocks.updateSet).not.toHaveBeenCalled();
  });
});

describe("deleteBikeRentalConsent", () => {
  it("deletes the consent row by id", async () => {
    await deleteBikeRentalConsent("c-1");
    expect(mocks.deleteWhere).toHaveBeenCalledTimes(1);
  });

  it("writes through the given transaction when one is passed", async () => {
    const txDeleteWhere = vi.fn();
    const tx = { delete: () => ({ where: txDeleteWhere }) } as unknown as Parameters<typeof deleteBikeRentalConsent>[1];
    await deleteBikeRentalConsent("c-1", tx);
    expect(txDeleteWhere).toHaveBeenCalledTimes(1);
    expect(mocks.deleteWhere).not.toHaveBeenCalled();
  });
});

describe("waitForInFlightDuplicateRequestId", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  it("returns ready immediately when initialRequestId is already set", async () => {
    await expect(
      waitForInFlightDuplicateRequestId("org-1", "p-1", "Model", "pedal_bike", "c-1", "req-initial"),
    ).resolves.toEqual({ status: "ready", requestId: "req-initial" });
    expect(mocks.limit).not.toHaveBeenCalled();
  });

  it("polls until dustjunkieRequestId is finalized on the placeholder row", async () => {
    let poll = 0;
    mocks.limit.mockImplementation(async () => {
      poll += 1;
      mocks.rows =
        poll === 1 ? [consentRow({ dustjunkieRequestId: null })] : [consentRow({ dustjunkieRequestId: "req-final" })];
    });

    const resultPromise = waitForInFlightDuplicateRequestId("org-1", "p-1", "Model", "pedal_bike", "c-1", null);

    await vi.advanceTimersByTimeAsync(250);
    await vi.advanceTimersByTimeAsync(250);

    await expect(resultPromise).resolves.toEqual({ status: "ready", requestId: "req-final" });
  });

  it("returns released when the recent row belongs to a different consent id", async () => {
    mocks.rows = [consentRow({ id: "c-other", dustjunkieRequestId: null })];

    const resultPromise = waitForInFlightDuplicateRequestId("org-1", "p-1", "Model", "pedal_bike", "c-1", null);

    await vi.advanceTimersByTimeAsync(250);

    await expect(resultPromise).resolves.toEqual({ status: "released" });
  });

  it("returns released when the placeholder row disappears", async () => {
    mocks.rows = [];

    const resultPromise = waitForInFlightDuplicateRequestId("org-1", "p-1", "Model", "pedal_bike", "c-1", null);

    await vi.advanceTimersByTimeAsync(250);

    await expect(resultPromise).resolves.toEqual({ status: "released" });
  });

  it("returns timeout when dustjunkieRequestId never appears within the poll budget", async () => {
    mocks.rows = [consentRow({ dustjunkieRequestId: null })];

    const resultPromise = waitForInFlightDuplicateRequestId("org-1", "p-1", "Model", "pedal_bike", "c-1", null);

    await vi.advanceTimersByTimeAsync(15_000);

    await expect(resultPromise).resolves.toEqual({ status: "timeout" });
  });
});
