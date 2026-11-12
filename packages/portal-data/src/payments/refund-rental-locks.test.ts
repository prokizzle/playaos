import { bikeInventory, bikeRentals, events } from "@playa-os/db/schema";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { lockRefundedRentalWindows } from "./refund-rental-locks";

const dialect = new PgDialect();
const NAMES = new Map<unknown, string>([
  [bikeRentals, "bike_rentals"],
  [events, "events"],
  [bikeInventory, "bike_inventory"],
]);
const locks: { table: string; mode: string; params: unknown[] }[] = [];
let rentals: { id: string; eventId: string | null; bikeId: string | null }[] = [];

const tx = {
  select: vi.fn(() => ({
    from: (table: unknown) => ({
      where: (where: never) => ({
        orderBy: () => ({
          for: async (mode: string) => {
            const name = NAMES.get(table) ?? "?";
            locks.push({ table: name, mode, params: dialect.sqlToQuery(where).params });
            return name === "bike_rentals" ? rentals : [];
          },
        }),
      }),
    }),
  })),
} as unknown as Parameters<typeof lockRefundedRentalWindows>[0];

beforeEach(() => {
  locks.length = 0;
  rentals = [];
});

describe("lockRefundedRentalWindows (playa-0i3qp.11.128)", () => {
  // The pending_payment update fires the window trigger in scan order, taking each rental's event then
  // its bike; held first in id order, the trigger cannot take two events or two bikes out of order.
  it("locks the reserved rentals, then their events by id, then their bikes by id", async () => {
    rentals = [
      { id: "r1", eventId: "event-b", bikeId: "bike-2" },
      { id: "r2", eventId: "event-a", bikeId: "bike-1" },
      { id: "r3", eventId: "event-b", bikeId: "bike-3" },
    ];

    await lockRefundedRentalWindows(tx, "org-1", "gb-1");

    expect(locks.map((lock) => `${lock.table}:${lock.mode}`)).toEqual([
      "bike_rentals:no key update",
      "events:update",
      "bike_inventory:no key update",
    ]);
    expect(locks[0]?.params).toEqual(expect.arrayContaining(["org-1", "gb-1", "reserved"]));
    expect(locks[1]?.params).toEqual(["org-1", "event-a", "event-b"]);
    expect(locks[2]?.params).toEqual(["org-1", "bike-1", "bike-2", "bike-3"]);
  });

  it("skips rentals the trigger does not check: no event or no bike", async () => {
    rentals = [
      { id: "r1", eventId: null, bikeId: "bike-1" },
      { id: "r2", eventId: "event-a", bikeId: null },
    ];

    await lockRefundedRentalWindows(tx, "org-1", "gb-1");

    expect(locks.map((lock) => lock.table)).toEqual(["bike_rentals"]);
  });
});
