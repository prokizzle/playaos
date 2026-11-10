import type { AdminBikeInventory, AdminBikeRental, PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { createServiceClient } from "@/lib/supabase/server";

import { buildBikesDomain } from "./bikes";

vi.mock("@/lib/supabase/server", () => ({ createServiceClient: vi.fn() }));

const inventory: AdminBikeInventory = {
  id: "bike-1",
  bikeId: "B-01",
  typeId: "type-1",
  status: "available",
  currentRenterId: null,
  notes: "Blue frame",
  createdAt: null,
  updatedAt: null,
  ownershipType: "camp_owned",
  ownerId: null,
  orgId: "org-1",
  bikeType: { name: "Cruiser" },
  currentRenter: null,
};

const rental: AdminBikeRental = {
  id: "rental-1",
  memberId: "member-1",
  bikeId: "bike-1",
  typeId: "type-1",
  year: 2026,
  eventId: null,
  status: "checked_out",
  waiverSignedAt: "2026-07-01T00:00:00Z",
  waiverDocumentId: null,
  paymentTransactionId: "txn-1",
  depositPaid: true,
  depositAmount: "125.50",
  checkedOutAt: "2026-07-02T00:00:00Z",
  checkedOutBy: null,
  returnedAt: null,
  returnedTo: null,
  depositStatus: null,
  damageNotes: null,
  createdAt: "2026-06-01T00:00:00Z",
  updatedAt: null,
  orgId: "org-1",
  member: { name: "Ada Member", email: "ada@example.com" },
  bikeType: { name: "Cruiser" },
  bike: { bikeId: "B-01" },
};

function fakeClient(client: Record<string, unknown>): () => PlayaOSClient {
  return () => client as unknown as PlayaOSClient;
}

describe("bikes domain — PlayaOS backend", () => {
  it("maps admin reads to existing page rows and passes explicit camp year", async () => {
    const adminInventory = vi.fn().mockResolvedValue([inventory]);
    const adminTypes = vi.fn().mockResolvedValue([{ id: "type-1", name: "Cruiser" }]);
    const adminRentals = vi.fn().mockResolvedValue([rental]);
    const domain = buildBikesDomain(fakeClient({ bikes: { adminInventory, adminTypes, adminRentals } }), "playaos");

    await expect(domain.getAdminPageData(2026)).resolves.toEqual({
      inventory: [
        {
          id: "bike-1",
          bike_id: "B-01",
          status: "available",
          notes: "Blue frame",
          bike_type: { name: "Cruiser" },
          current_renter: null,
        },
      ],
      bikeTypes: [{ id: "type-1", name: "Cruiser" }],
      rentals: [
        {
          id: "rental-1",
          status: "checked_out",
          member: { name: "Ada Member", email: "ada@example.com" },
          bike_type: { name: "Cruiser" },
          deposit_amount: 125.5,
          deposit_paid: true,
          payment_transaction_id: "txn-1",
          waiver_signed_at: "2026-07-01T00:00:00Z",
          created_at: "2026-06-01T00:00:00Z",
          checked_out_at: "2026-07-02T00:00:00Z",
          bike: { bike_id: "B-01" },
        },
      ],
    });
    expect(adminInventory).toHaveBeenCalledWith();
    expect(adminTypes).toHaveBeenCalledWith();
    expect(adminRentals).toHaveBeenCalledWith({ year: 2026 });
  });
});

describe("bikes domain — legacy backend", () => {
  it("retains camp-owned, active-type, and open-rental query filters", async () => {
    const queried: Record<string, unknown[]> = {};
    const resultFor = (table: string) => {
      const result = { data: table === "bike_types" ? [{ id: "type-1", name: "Cruiser" }] : [], error: null };
      const query = {
        select: vi.fn(() => query),
        eq: vi.fn((...args: unknown[]) => {
          queried[table] = [...(queried[table] ?? []), ["eq", ...args]];
          return query;
        }),
        not: vi.fn((...args: unknown[]) => {
          queried[table] = [...(queried[table] ?? []), ["not", ...args]];
          return query;
        }),
        order: vi.fn((...args: unknown[]) => {
          queried[table] = [...(queried[table] ?? []), ["order", ...args]];
          return Promise.resolve(result);
        }),
      };
      return query;
    };
    vi.mocked(createServiceClient).mockReturnValue({ from: vi.fn(resultFor) } as never);
    const domain = buildBikesDomain(fakeClient({}), "legacy");

    await expect(domain.getAdminPageData(2026)).resolves.toMatchObject({ bikeTypes: [{ id: "type-1" }] });
    expect(queried.bike_inventory).toContainEqual(["eq", "ownership_type", "camp_owned"]);
    expect(queried.bike_types).toContainEqual(["eq", "is_active", true]);
    expect(queried.bike_rentals).toContainEqual(["eq", "year", 2026]);
    expect(queried.bike_rentals).toContainEqual(["not", "status", "in", '("returned","cancelled")']);
  });
});
