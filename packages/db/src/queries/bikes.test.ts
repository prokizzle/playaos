import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockBikeInventoryFindFirst,
  mockBikeInventoryFindMany,
  mockBikeRentalsFindFirst,
  mockBikeRentalsFindMany,
  mockBikeTypesFindFirst,
  mockBikeTypesFindMany,
  mockDbInsertReturning,
  mockDbInsertValues,
  mockDbUpdateReturning,
  mockDbUpdateWhereArgs,
  mockProfilesFindFirst,
  mockTxBikeInventoryFindFirst,
  mockTxBikeRentalsFindFirst,
  mockTxBikeTypesFindFirst,
  mockTxInsertReturning,
  mockTxInsertValues,
  mockTxProfilesFindFirst,
  mockTxUpdateReturning,
  mockTxUpdateWhereArgs,
  mockTxRentalLock,
  txCalls,
} = vi.hoisted(() => ({
  mockBikeInventoryFindFirst: vi.fn(),
  mockBikeInventoryFindMany: vi.fn(),
  mockBikeRentalsFindFirst: vi.fn(),
  mockBikeRentalsFindMany: vi.fn(),
  mockBikeTypesFindFirst: vi.fn(),
  mockBikeTypesFindMany: vi.fn(),
  mockDbInsertReturning: vi.fn(),
  mockDbInsertValues: vi.fn(),
  mockDbUpdateReturning: vi.fn(),
  mockDbUpdateWhereArgs: [] as unknown[],
  mockProfilesFindFirst: vi.fn(),
  mockTxBikeInventoryFindFirst: vi.fn(),
  mockTxBikeRentalsFindFirst: vi.fn(),
  mockTxBikeTypesFindFirst: vi.fn(),
  mockTxInsertReturning: vi.fn(),
  mockTxInsertValues: vi.fn(),
  mockTxProfilesFindFirst: vi.fn(),
  mockTxUpdateReturning: vi.fn(),
  mockTxUpdateWhereArgs: [] as unknown[],
  mockTxRentalLock: vi.fn(),
  txCalls: [] as string[],
}));

vi.mock("../client", () => ({
  dbAdmin: {
    query: {
      bikeInventory: { findFirst: mockBikeInventoryFindFirst, findMany: mockBikeInventoryFindMany },
      bikeRentals: { findFirst: mockBikeRentalsFindFirst, findMany: mockBikeRentalsFindMany },
      bikeTypes: { findFirst: mockBikeTypesFindFirst, findMany: mockBikeTypesFindMany },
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
        where: (condition: unknown) => {
          mockDbUpdateWhereArgs.push(condition);
          return {
            returning: () => mockDbUpdateReturning(),
          };
        },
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
        select: () => ({
          from: () => ({
            where: (condition: unknown) => ({
              limit: () => ({
                for: (mode: string) => {
                  txCalls.push(`lock rental ${mode}`);
                  return mockTxRentalLock(condition, mode);
                },
              }),
            }),
          }),
        }),
        update: (table: unknown) => ({
          set: () => ({
            where: (condition: unknown) => {
              txCalls.push(table === bikeRentals ? "update rental" : "update bike");
              mockTxUpdateWhereArgs.push(condition);
              return {
                returning: () => mockTxUpdateReturning(),
              };
            },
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

import { and, eq, isNull, notInArray } from "drizzle-orm";

import { bikeInventory, bikeRentals, bikeTypes, profiles } from "../schema/schema";
import {
  assignBike,
  BikeNotFoundError,
  createBike,
  getBikeById,
  listActiveBikeTypes,
  listAdminBikeInventory,
  listAdminBikeRentals,
  listBikes,
  registerBikeInterest,
  updateBike,
} from "./bikes";

const ORG_ID = "org-1";
const BIKE_ID = "bike-1";
const MEMBER_ID = "member-1";
const RENTAL_ID = "rental-1";
const TYPE_ID = "type-1";

beforeEach(() => {
  vi.clearAllMocks();
  mockDbUpdateWhereArgs.length = 0;
  mockTxUpdateWhereArgs.length = 0;
  txCalls.length = 0;
  mockTxRentalLock.mockResolvedValue([]);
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

describe("admin bike reads", () => {
  it("filters inventory to camp-owned rows and scopes joined relations", async () => {
    mockBikeInventoryFindMany.mockResolvedValueOnce([]);
    await listAdminBikeInventory(ORG_ID);

    const opts = mockBikeInventoryFindMany.mock.calls[0][0] as {
      where: unknown;
      with: { bikeType: { where: unknown }; profile_currentRenterId: { where: unknown } };
    };
    expect(opts.where).toEqual(and(eq(bikeInventory.orgId, ORG_ID), eq(bikeInventory.ownershipType, "camp_owned")));
    expect(opts.with.bikeType.where).toEqual(eq(bikeTypes.orgId, ORG_ID));
    expect(opts.with.profile_currentRenterId.where).toEqual(eq(profiles.orgId, ORG_ID));
  });

  it("returns only active bike types ordered by name", async () => {
    mockBikeTypesFindMany.mockResolvedValueOnce([]);
    await listActiveBikeTypes(ORG_ID);

    const opts = mockBikeTypesFindMany.mock.calls[0][0] as { where: unknown; orderBy: unknown[] };
    expect(opts.where).toEqual(and(eq(bikeTypes.orgId, ORG_ID), eq(bikeTypes.isActive, true)));
    expect(opts.orderBy).toHaveLength(1);
  });

  it("filters active rentals by org and the caller's scope, and scopes all joined relations", async () => {
    mockBikeRentalsFindMany.mockResolvedValueOnce([]);
    const inScope = and(isNull(bikeRentals.eventId), eq(bikeRentals.year, 2026));
    if (!inScope) throw new Error("scope condition missing");
    await listAdminBikeRentals(ORG_ID, inScope, 2026);

    const opts = mockBikeRentalsFindMany.mock.calls[0][0] as {
      where: unknown;
      with: { profile_memberId: { where: unknown }; bikeType: { where: unknown }; bikeInventory: { where: unknown } };
    };
    expect(opts.where).toEqual(
      and(eq(bikeRentals.orgId, ORG_ID), inScope, notInArray(bikeRentals.status, ["returned", "cancelled"])),
    );
    expect(opts.with.profile_memberId.where).toEqual(eq(profiles.orgId, ORG_ID));
    expect(opts.with.bikeType.where).toEqual(eq(bikeTypes.orgId, ORG_ID));
    expect(opts.with.bikeInventory.where).toEqual(eq(bikeInventory.orgId, ORG_ID));
  });

  it("labels an event rental with no stored year with the scope's year, and keeps a stored one", async () => {
    mockBikeRentalsFindMany.mockResolvedValueOnce([
      { id: "event-rental", eventId: "event-a", year: null },
      { id: "dated-rental", eventId: "event-a", year: 2027 },
    ]);
    const inScope = eq(bikeRentals.eventId, "event-a");

    const rows = await listAdminBikeRentals(ORG_ID, inScope, 2028);

    expect(rows.map((row) => [row.id, row.year])).toEqual([
      ["event-rental", 2028],
      ["dated-rental", 2027],
    ]);
  });
});

describe("assignBike", () => {
  it("rejects a renter that is not a member of the org before renting inventory", async () => {
    mockTxProfilesFindFirst.mockResolvedValueOnce(undefined);

    await expect(
      assignBike({ orgId: ORG_ID, bikeId: BIKE_ID, memberId: MEMBER_ID, year: 2026 }),
    ).rejects.toBeInstanceOf(BikeNotFoundError);

    expect(mockTxUpdateReturning).not.toHaveBeenCalled();
    expect(mockTxInsertValues).not.toHaveBeenCalled();
  });

  it("records the legacy camp year for a checked-out rental", async () => {
    await expect(assignBike({ orgId: ORG_ID, bikeId: BIKE_ID, memberId: MEMBER_ID, year: 2026 })).resolves.toEqual({
      rentalId: RENTAL_ID,
    });

    expect(mockTxInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID, memberId: MEMBER_ID, year: 2026 }),
    );
  });

  it("conflicts when a reserved rental was cancelled before checkout commits", async () => {
    const { BikeConflictError } = await import("./bikes");
    mockTxRentalLock.mockResolvedValueOnce([{ id: RENTAL_ID }]);
    // inventory update succeeds, then rental update matches zero rows
    mockTxUpdateReturning.mockResolvedValueOnce([{ id: BIKE_ID }]).mockResolvedValueOnce([]);

    await expect(
      assignBike({ orgId: ORG_ID, bikeId: BIKE_ID, memberId: MEMBER_ID, year: 2026 }),
    ).rejects.toBeInstanceOf(BikeConflictError);

    expect(mockTxUpdateWhereArgs).toHaveLength(2);
    expect(mockTxUpdateWhereArgs[1]).toEqual(
      and(eq(bikeRentals.id, RENTAL_ID), eq(bikeRentals.orgId, ORG_ID), eq(bikeRentals.status, "reserved")),
    );
  });

  it("locks the reserved rental before it rents the bike, the order checkout takes", async () => {
    // Arrange
    mockTxRentalLock.mockResolvedValueOnce([{ id: RENTAL_ID }]);
    mockTxUpdateReturning.mockResolvedValueOnce([{ id: BIKE_ID }]).mockResolvedValueOnce([{ id: RENTAL_ID }]);

    // Act
    await assignBike({ orgId: ORG_ID, bikeId: BIKE_ID, memberId: MEMBER_ID, year: 2026 });

    // Assert
    expect(txCalls).toEqual(["lock rental no key update", "update bike", "update rental"]);
    expect(mockTxRentalLock).toHaveBeenCalledWith(
      and(
        eq(bikeRentals.memberId, MEMBER_ID),
        isNull(bikeRentals.eventId),
        eq(bikeRentals.year, 2026),
        eq(bikeRentals.typeId, TYPE_ID),
        eq(bikeRentals.status, "reserved"),
        eq(bikeRentals.orgId, ORG_ID),
      ),
      "no key update",
    );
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
