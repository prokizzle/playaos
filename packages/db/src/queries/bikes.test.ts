import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockBikeInventoryFindFirst,
  mockBikeInventoryFindMany,
  mockBikeTypesFindFirst,
  mockDbInsertReturning,
  mockDbInsertValues,
  mockDbUpdateReturning,
  mockProfilesFindFirst,
  mockTxBikeInventoryFindFirst,
  mockTxBikeRentalsFindFirst,
  mockTxBikeTypesFindFirst,
  mockTxInsertReturning,
  mockTxInsertValues,
  mockTxProfilesFindFirst,
  mockTxUpdateReturning,
} = vi.hoisted(() => ({
  mockBikeInventoryFindFirst: vi.fn(),
  mockBikeInventoryFindMany: vi.fn(),
  mockBikeTypesFindFirst: vi.fn(),
  mockDbInsertReturning: vi.fn(),
  mockDbInsertValues: vi.fn(),
  mockDbUpdateReturning: vi.fn(),
  mockProfilesFindFirst: vi.fn(),
  mockTxBikeInventoryFindFirst: vi.fn(),
  mockTxBikeRentalsFindFirst: vi.fn(),
  mockTxBikeTypesFindFirst: vi.fn(),
  mockTxInsertReturning: vi.fn(),
  mockTxInsertValues: vi.fn(),
  mockTxProfilesFindFirst: vi.fn(),
  mockTxUpdateReturning: vi.fn(),
}));

vi.mock("../client", () => ({
  dbAdmin: {
    query: {
      bikeInventory: { findFirst: mockBikeInventoryFindFirst, findMany: mockBikeInventoryFindMany },
      bikeTypes: { findFirst: mockBikeTypesFindFirst },
      profiles: { findFirst: mockProfilesFindFirst },
    },
    insert: () => ({
      values: (...args: unknown[]) => {
        mockDbInsertValues(...args);
        return { returning: () => mockDbInsertReturning() };
      },
    }),
    update: () => ({
      set: () => ({
        where: () => ({
          returning: () => mockDbUpdateReturning(),
        }),
      }),
    }),
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        query: {
          bikeInventory: { findFirst: mockTxBikeInventoryFindFirst },
          bikeRentals: { findFirst: mockTxBikeRentalsFindFirst },
          bikeTypes: { findFirst: mockTxBikeTypesFindFirst },
          profiles: { findFirst: mockTxProfilesFindFirst },
        },
        update: () => ({
          set: () => ({
            where: () => ({
              returning: () => mockTxUpdateReturning(),
            }),
          }),
        }),
        insert: () => ({
          values: (...args: unknown[]) => {
            mockTxInsertValues(...args);
            return { returning: () => mockTxInsertReturning() };
          },
        }),
      };
      return fn(tx);
    },
  },
}));

import { eq } from "drizzle-orm";

import { bikeTypes, profiles } from "../schema/schema";
import {
  assignBike,
  BikeNotFoundError,
  createBike,
  getBikeById,
  listBikes,
  registerBikeInterest,
  updateBike,
} from "./bikes";

const ORG_ID = "org-1";
const BIKE_ID = "bike-1";
const MEMBER_ID = "member-1";
const TYPE_ID = "type-1";

beforeEach(() => {
  vi.clearAllMocks();
  mockBikeTypesFindFirst.mockResolvedValue({ id: TYPE_ID });
  mockProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID });
  mockDbInsertReturning.mockResolvedValue([{ id: BIKE_ID }]);
  mockDbUpdateReturning.mockResolvedValue([{ id: BIKE_ID }]);

  mockTxBikeInventoryFindFirst.mockResolvedValue({ id: BIKE_ID, typeId: TYPE_ID, status: "available" });
  mockTxBikeRentalsFindFirst.mockResolvedValue(undefined);
  mockTxBikeTypesFindFirst.mockResolvedValue({ id: TYPE_ID });
  mockTxProfilesFindFirst.mockResolvedValue({ id: MEMBER_ID });
  mockTxUpdateReturning.mockResolvedValue([{ id: BIKE_ID }]);
  mockTxInsertReturning.mockResolvedValue([{ id: "rental-1" }]);
});

describe("createBike", () => {
  it("rejects a bike type that is not owned by the org before inserting inventory", async () => {
    mockBikeTypesFindFirst.mockResolvedValueOnce(undefined);

    await expect(createBike({ orgId: ORG_ID, bikeId: "BIKE-001", typeId: TYPE_ID })).rejects.toBeInstanceOf(
      BikeNotFoundError,
    );

    expect(mockDbInsertValues).not.toHaveBeenCalled();
  });
});

describe("getBikeById / listBikes relation scoping", () => {
  it("scopes bikeType and current-renter joins to the org on get (PLA-1206)", async () => {
    mockBikeInventoryFindFirst.mockResolvedValueOnce(null);
    await getBikeById(BIKE_ID, ORG_ID);

    const opts = mockBikeInventoryFindFirst.mock.calls[0][0] as {
      with: { bikeType: { where: unknown }; profile_currentRenterId: { where: unknown } };
    };
    expect(opts.with.bikeType.where).toEqual(eq(bikeTypes.orgId, ORG_ID));
    expect(opts.with.profile_currentRenterId.where).toEqual(eq(profiles.orgId, ORG_ID));
  });

  it("scopes the same joins on list", async () => {
    mockBikeInventoryFindMany.mockResolvedValueOnce([]);
    await listBikes(ORG_ID);

    const opts = mockBikeInventoryFindMany.mock.calls[0][0] as {
      with: { bikeType: { where: unknown }; profile_currentRenterId: { where: unknown } };
    };
    expect(opts.with.bikeType.where).toEqual(eq(bikeTypes.orgId, ORG_ID));
    expect(opts.with.profile_currentRenterId.where).toEqual(eq(profiles.orgId, ORG_ID));
  });
});

describe("assignBike", () => {
  it("rejects a renter that is not a member of the org before renting inventory", async () => {
    mockTxProfilesFindFirst.mockResolvedValueOnce(undefined);

    await expect(assignBike({ orgId: ORG_ID, bikeId: BIKE_ID, memberId: MEMBER_ID })).rejects.toBeInstanceOf(
      BikeNotFoundError,
    );

    expect(mockTxUpdateReturning).not.toHaveBeenCalled();
    expect(mockTxInsertValues).not.toHaveBeenCalled();
  });
});

describe("updateBike", () => {
  it("rejects a replacement bike type that is not owned by the org before updating inventory", async () => {
    mockBikeTypesFindFirst.mockResolvedValueOnce(undefined);

    await expect(updateBike(BIKE_ID, ORG_ID, { typeId: TYPE_ID })).rejects.toBeInstanceOf(BikeNotFoundError);

    expect(mockDbUpdateReturning).not.toHaveBeenCalled();
  });
});

describe("registerBikeInterest", () => {
  it("rejects a member that is not in the org before inserting a rental", async () => {
    mockTxProfilesFindFirst.mockResolvedValueOnce(undefined);

    await expect(
      registerBikeInterest({ orgId: ORG_ID, memberId: MEMBER_ID, typeId: TYPE_ID, year: 2026 }),
    ).rejects.toBeInstanceOf(BikeNotFoundError);

    expect(mockTxInsertValues).not.toHaveBeenCalled();
  });

  it("rejects a bike type that is not owned by the org before inserting a rental", async () => {
    mockTxBikeTypesFindFirst.mockResolvedValueOnce(undefined);

    await expect(
      registerBikeInterest({ orgId: ORG_ID, memberId: MEMBER_ID, typeId: TYPE_ID, year: 2026 }),
    ).rejects.toBeInstanceOf(BikeNotFoundError);

    expect(mockTxInsertValues).not.toHaveBeenCalled();
  });
});
