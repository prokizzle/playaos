import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * playa-0i3qp.11.40: the shared bike inventory status writer. The full from × to matrix is pinned
 * against BIKE_STATUS_TRANSITIONS, and a checked-out bike cannot be flipped back to available.
 */

const h = vi.hoisted(() => {
  const state = {
    bike: null as { id: string; status: string; notes?: string | null } | null,
    checkedOut: [] as { id: string }[],
    set: vi.fn(),
    rentalWhere: vi.fn(),
  };
  const tx = {
    select: vi.fn((fields: Record<string, unknown>) => {
      const isRental = "id" in fields && !("status" in fields);
      const chain = {
        from: () => chain,
        where: (cond: unknown) => {
          if (isRental) state.rentalWhere(cond);
          return chain;
        },
        for: async () => (state.bike ? [state.bike] : []),
        limit: async () => state.checkedOut,
      };
      return chain;
    }),
    update: vi.fn(() => ({
      set: (values: unknown) => {
        state.set(values);
        return { where: async () => undefined };
      },
    })),
  };
  return { state, tx };
});

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(h.tx) },
}));
vi.mock("@playa-os/db/schema", () => ({
  bikeInventory: {
    id: "bikeInventory.id",
    orgId: "bikeInventory.orgId",
    status: "bikeInventory.status",
    notes: "bikeInventory.notes",
  },
  bikeRentals: {
    id: "bikeRentals.id",
    orgId: "bikeRentals.orgId",
    bikeId: "bikeRentals.bikeId",
    status: "bikeRentals.status",
  },
}));

import { BIKE_STATUS_TRANSITIONS, BIKE_STATUSES, type BikeStatus } from "../contracts/inventory";
import { AdminBikeError } from "../members/admin-bike-error";
import { setBikeInventoryStatus, settleBikeReturn } from "./bike-status";

const ALLOWED: Record<BikeStatus, BikeStatus[]> = {
  available: ["available", "rented", "maintenance", "retired"],
  rented: ["rented", "available", "maintenance"],
  maintenance: ["maintenance", "available", "retired"],
  retired: ["retired"],
};

beforeEach(() => {
  h.state.bike = { id: "inv-1", status: "available" };
  h.state.checkedOut = [];
  h.state.set.mockReset();
  h.state.rentalWhere.mockReset();
});

describe("setBikeInventoryStatus (playa-0i3qp.11.40)", () => {
  it("pins the same matrix as BIKE_STATUS_TRANSITIONS", () => {
    for (const from of BIKE_STATUSES) {
      expect([from, ...BIKE_STATUS_TRANSITIONS[from]].sort(), from).toEqual([...ALLOWED[from]].sort());
    }
  });

  const cells = BIKE_STATUSES.flatMap((from) => BIKE_STATUSES.map((to) => ({ from, to })));

  it.each(cells.filter(({ from, to }) => ALLOWED[from].includes(to)))("allows $from → $to", async ({ from, to }) => {
    h.state.bike = { id: "inv-1", status: from };

    await setBikeInventoryStatus("org-1", { bikeId: "inv-1", status: to, notes: "n" });

    expect(h.state.set).toHaveBeenCalledWith(expect.objectContaining({ status: to, notes: "n" }));
  });

  it.each(cells.filter(({ from, to }) => !ALLOWED[from].includes(to)))("refuses $from → $to", async ({ from, to }) => {
    h.state.bike = { id: "inv-1", status: from };

    await expect(setBikeInventoryStatus("org-1", { bikeId: "inv-1", status: to })).rejects.toMatchObject({
      name: "ContractError",
      message: expect.stringContaining(`from '${from}' to '${to}'`),
    });
    expect(h.state.set).not.toHaveBeenCalled();
  });

  // Every allowed move that leaves the bike's status, other than to rented or maintenance.
  const leavesCheckout = cells.filter(
    ({ from, to }) => from !== to && ALLOWED[from].includes(to) && to !== "rented" && to !== "maintenance",
  );

  it("guards every move but rented and maintenance", () => {
    expect(leavesCheckout.map(({ from, to }) => `${from}→${to}`).sort()).toEqual(
      ["available→retired", "maintenance→available", "maintenance→retired", "rented→available"].sort(),
    );
  });

  it.each(leavesCheckout)("refuses $from → $to while a rental has the bike checked out", async ({ from, to }) => {
    h.state.bike = { id: "inv-1", status: from };
    h.state.checkedOut = [{ id: "rental-1" }];

    const err = await setBikeInventoryStatus("org-1", { bikeId: "inv-1", status: to }).catch((e) => e);

    expect(err).toBeInstanceOf(AdminBikeError);
    expect(err).toMatchObject({ code: "conflict", reason: "BIKE_CHECKED_OUT" });
    expect(h.state.set).not.toHaveBeenCalled();
  });

  it("still allows rented → maintenance while the bike is checked out", async () => {
    h.state.bike = { id: "inv-1", status: "rented" };
    h.state.checkedOut = [{ id: "rental-1" }];

    await setBikeInventoryStatus("org-1", { bikeId: "inv-1", status: "maintenance" });

    expect(h.state.set).toHaveBeenCalledWith(expect.objectContaining({ status: "maintenance" }));
  });

  it("allows available → retired when no rental has the bike", async () => {
    await setBikeInventoryStatus("org-1", { bikeId: "inv-1", status: "retired" });

    expect(h.state.set).toHaveBeenCalledWith(expect.objectContaining({ status: "retired" }));
  });

  it("does not look for rentals when the bike is already available", async () => {
    await setBikeInventoryStatus("org-1", { bikeId: "inv-1", status: "available" });

    expect(h.state.rentalWhere).not.toHaveBeenCalled();
  });

  it("answers not_found for a missing or foreign bike", async () => {
    h.state.bike = null;

    await expect(setBikeInventoryStatus("org-1", { bikeId: "inv-x", status: "maintenance" })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("refuses a stored status outside the table", async () => {
    h.state.bike = { id: "inv-1", status: "stolen" };

    await expect(setBikeInventoryStatus("org-1", { bikeId: "inv-1", status: "available" })).rejects.toMatchObject({
      name: "ContractError",
    });
    expect(h.state.set).not.toHaveBeenCalled();
  });
});

describe("settleBikeReturn (#2392 review)", () => {
  const tx = h.tx as unknown as Parameters<typeof settleBikeReturn>[0];
  beforeEach(() => {
    h.state.set.mockReset();
    h.state.checkedOut = [];
  });

  it("makes a rented bike available with the return's damage note", async () => {
    h.state.bike = { id: "bike-1", status: "rented", notes: "old" };
    await expect(settleBikeReturn(tx, "org-1", "bike-1", "scratched")).resolves.toBe("available");
    expect(h.state.set).toHaveBeenCalledWith(
      expect.objectContaining({ status: "available", currentRenterId: null, notes: "scratched" }),
    );
  });

  it("keeps a maintenance bike in maintenance and its repair note when no damage is recorded", async () => {
    h.state.bike = { id: "bike-1", status: "maintenance", notes: "flat tyre" };
    await expect(settleBikeReturn(tx, "org-1", "bike-1")).resolves.toBe("maintenance");
    expect(h.state.set).toHaveBeenCalledWith(
      expect.objectContaining({ status: "maintenance", currentRenterId: null, notes: "flat tyre" }),
    );
  });

  it.each(["available", "retired"])("refuses the return of a %s bike", async (status) => {
    h.state.bike = { id: "bike-1", status };
    const err = await settleBikeReturn(tx, "org-1", "bike-1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AdminBikeError);
    expect(err).toMatchObject({ code: "conflict", reason: "BIKE_NOT_RENTED" });
    expect(h.state.set).not.toHaveBeenCalled();
  });

  it("is not_found for an unknown bike", async () => {
    h.state.bike = null;
    await expect(settleBikeReturn(tx, "org-1", "bike-1")).rejects.toMatchObject({ code: "not_found" });
  });

  it("recovers a checked-out bike moved to maintenance: checkout, maintenance, then return", async () => {
    // Checked out: the bike is rented and a rental has it.
    h.state.bike = { id: "bike-1", status: "rented", notes: null };
    h.state.checkedOut = [{ id: "rental-1" }];
    await setBikeInventoryStatus("org-1", { bikeId: "bike-1", status: "maintenance", notes: "brakes" });
    expect(h.state.set).toHaveBeenLastCalledWith(expect.objectContaining({ status: "maintenance" }));
    // Still checked out, so it cannot go straight back to available.
    h.state.bike = { id: "bike-1", status: "maintenance", notes: "brakes" };
    await expect(setBikeInventoryStatus("org-1", { bikeId: "bike-1", status: "available" })).rejects.toMatchObject({
      reason: "BIKE_CHECKED_OUT",
    });
    // Nor can it be retired: settleBikeReturn refuses a retired bike, stranding the rental (#2392 review).
    await expect(setBikeInventoryStatus("org-1", { bikeId: "bike-1", status: "retired" })).rejects.toMatchObject({
      code: "conflict",
      reason: "BIKE_CHECKED_OUT",
    });
    expect(h.state.set).toHaveBeenLastCalledWith(expect.objectContaining({ status: "maintenance" }));
    // The return is the recovery path, and the bike stays in maintenance.
    await expect(settleBikeReturn(tx, "org-1", "bike-1")).resolves.toBe("maintenance");
    expect(h.state.set).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: "maintenance", currentRenterId: null, notes: "brakes" }),
    );
  });
});
