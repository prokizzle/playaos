import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ values: vi.fn() }));
vi.mock("@playa-os/db", () => ({ buildPublicRlsToken: vi.fn().mockReturnValue("token") }));
vi.mock("@playa-os/db/client", () => ({
  dbRls: { rls: (_token: unknown, fn: (tx: unknown) => unknown) => fn({ insert: () => ({ values: m.values }) }) },
}));

const { createShelterShareListing } = await import("./share-listing");

const input = { supabaseUserId: "sb-1", shelterType: "tent", name: "Dome", maxOccupants: 2 };
beforeEach(() => {
  m.values.mockReset();
  m.values.mockResolvedValue(undefined);
});

it("stores the asking price in whole dollars, as the marketplace renders it", async () => {
  await createShelterShareListing({ ...input, askingPrice: 499.6 });
  expect(m.values).toHaveBeenCalledWith(expect.objectContaining({ price: 500 }));
});

it("stores no price when none is asked", async () => {
  await createShelterShareListing({ ...input, askingPrice: null });
  expect(m.values).toHaveBeenCalledWith(expect.objectContaining({ price: null }));
});
