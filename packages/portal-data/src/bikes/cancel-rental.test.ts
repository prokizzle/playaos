import { BikeNotFoundError } from "@playa-os/db";
import { bikeRentals, events } from "@playa-os/db/schema";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  rentalRows: vi.fn(),
  eventRows: vi.fn(),
  updateReturning: vi.fn(),
  locks: [] as string[],
}));

vi.mock("@playa-os/db/client", () => {
  const select = () => ({
    from: (table: unknown) => {
      const rows = table === events ? h.eventRows : h.rentalRows;
      const name = table === events ? "events" : table === bikeRentals ? "bike_rentals" : "other";
      const chain = {
        where: () => chain,
        limit: () => chain,
        for: (strength: string) => {
          h.locks.push(`${name}:${strength}`);
          return chain;
        },
        // biome-ignore lint/suspicious/noThenProperty: thenable Drizzle chain mock
        then: (resolve: (rows: unknown[]) => unknown, reject: (e: unknown) => unknown) =>
          Promise.resolve(rows()).then(resolve, reject),
      };
      return chain;
    },
  });
  const tx = {
    select,
    update: () => ({ set: () => ({ where: () => ({ returning: h.updateReturning }) }) }),
  };
  return { dbAdmin: { transaction: async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx) } };
});

import { cancelMemberBikeRental } from "./cancel-rental";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const input = { orgId: "org-1", memberId: "member-1", rentalId: "rental-1", hideDrafts: false };

beforeEach(() => {
  h.locks.length = 0;
  h.rentalRows.mockReset().mockReturnValue([{ id: "rental-1", eventId: EVENT_ID }]);
  h.eventRows.mockReset().mockReturnValue([{ status: "published" }]);
  h.updateReturning.mockReset().mockResolvedValue([{ id: "rental-1" }]);
});

describe("cancelMemberBikeRental (playa-0i3qp.11.2.33)", () => {
  it("cancels a rental on a published event, locking the rental before the event", async () => {
    await expect(cancelMemberBikeRental(input)).resolves.toEqual({ id: "rental-1" });
    expect(h.locks).toEqual(["bike_rentals:update", "events:share"]);
    expect(h.updateReturning).toHaveBeenCalledOnce();
  });

  it("refuses a rental on an archived event without writing", async () => {
    h.eventRows.mockReturnValue([{ status: "archived" }]);
    await expect(cancelMemberBikeRental(input)).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(h.updateReturning).not.toHaveBeenCalled();
  });

  it("cancels an annual rental without reading an event", async () => {
    h.rentalRows.mockReturnValue([{ id: "rental-1", eventId: null }]);
    await expect(cancelMemberBikeRental(input)).resolves.toEqual({ id: "rental-1" });
    expect(h.eventRows).not.toHaveBeenCalled();
  });

  it("404s a rental the member does not own", async () => {
    h.rentalRows.mockReturnValue([]);
    await expect(cancelMemberBikeRental(input)).rejects.toBeInstanceOf(BikeNotFoundError);
    expect(h.updateReturning).not.toHaveBeenCalled();
  });

  // ADR-128: drafts are admin-only. A rental under a draft event the caller may not see reads as an
  // unknown rental, the same 404 body, and nothing is written (#2517 review, class B').
  it("404s a rental under a hidden draft event like an unknown one, without writing", async () => {
    h.eventRows.mockReturnValue([{ status: "draft" }]);
    const err = await cancelMemberBikeRental({ ...input, hideDrafts: true }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BikeNotFoundError);
    expect((err as Error).message).toBe("Rental not found or cannot be cancelled");
    expect(h.updateReturning).not.toHaveBeenCalled();
  });

  it("cancels a draft-event rental for a caller who sees drafts", async () => {
    h.eventRows.mockReturnValue([{ status: "draft" }]);
    await expect(cancelMemberBikeRental({ ...input, hideDrafts: false })).resolves.toEqual({ id: "rental-1" });
  });

  it("404s a rental that is no longer cancellable", async () => {
    h.updateReturning.mockResolvedValue([]);
    await expect(cancelMemberBikeRental(input)).rejects.toBeInstanceOf(BikeNotFoundError);
  });
});
