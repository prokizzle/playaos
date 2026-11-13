import type { PackingItem } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { encodePackingItemId } from "@/lib/playaos/domains/member-packing";
import { buildPackingOrganizerDomain, type PackingOrganizerClient } from "@/lib/playaos/domains/packing-organizer";

function fixture() {
  const packing = {
    list: vi.fn().mockResolvedValue({ year: 2024 }),
    containers: {
      list: vi.fn().mockResolvedValue({ year: 2024, containers: [{ id: "empty", name: "Empty", itemCount: 0 }] }),
      create: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
    },
    placements: {
      list: vi.fn().mockResolvedValue({
        year: 2024,
        items: [{ slug: "shelter/tent", name: "Tent", layer: "global", containerId: "bin" } as PackingItem],
      }),
      place: vi.fn(),
      unpack: vi.fn(),
    },
  };
  return { packing, domain: buildPackingOrganizerDomain(() => ({ packing }) as PackingOrganizerClient) };
}

describe("packing organizer member-bound domain", () => {
  it("uses the camp year from the API and includes empty account containers without transport claims", async () => {
    const { domain, packing } = fixture();
    const list = await domain.getList();
    expect(list.year).toBe(2024);
    expect(list.bins[0]).toMatchObject({ id: "empty", transport_type: "", itemCount: 0 });
    expect(list.items[0].id).toBe(encodePackingItemId("shelter/tent"));
    expect(packing.list).toHaveBeenCalledWith();
    expect(packing.placements.list).toHaveBeenCalledWith({ year: 2024 });
  });
  it("resolves a selected event's year through GET /packing (playa-0i3qp.11.140)", async () => {
    const { domain, packing } = fixture();
    const scope = { eventId: "11111111-1111-4111-8111-111111111111", year: 2031 };
    packing.list.mockResolvedValueOnce({ year: 2031 });
    const list = await domain.getList(scope);
    expect(packing.list).toHaveBeenCalledWith(scope);
    expect(list.year).toBe(2031);
    expect(packing.containers.list).toHaveBeenCalledWith({ year: 2031 });
    expect(packing.placements.list).toHaveBeenCalledWith({ year: 2031 });
  });
  it("writes in the year it is given, never re-reading an unscoped year (playa-0i3qp.11.140)", async () => {
    const { domain, packing } = fixture();
    const id = encodePackingItemId("shelter/tent");
    packing.placements.list.mockResolvedValue({
      year: 2031,
      items: [{ slug: "shelter/tent", name: "Tent", layer: "global", containerId: "bin" } as PackingItem],
    });
    await domain.createBin(" Test ", 2031);
    await domain.updateBin("bin", " Renamed ", 2031);
    await domain.assignItem("bin", id, 2031);
    await domain.removeItem("bin", id, 2031);
    await domain.deleteBin("bin", 2031);
    expect(packing.list).not.toHaveBeenCalled();
    expect(packing.containers.create).toHaveBeenCalledWith({ name: "Test", type: "other", year: 2031 });
    expect(packing.containers.update).toHaveBeenCalledWith("bin", { name: "Renamed", year: 2031 });
    expect(packing.placements.place).toHaveBeenCalledWith({ slug: "shelter/tent", containerId: "bin", year: 2031 });
    expect(packing.placements.list).toHaveBeenCalledWith({ year: 2031 });
    expect(packing.placements.unpack).toHaveBeenCalledWith({ slug: "shelter/tent", year: 2031 });
    expect(packing.containers.remove).toHaveBeenCalledWith("bin", { year: 2031 });
  });
  it("rejects mismatched assignments and malformed ids without unpacking an item", async () => {
    const { domain, packing } = fixture();
    await expect(domain.removeItem("other-bin", encodePackingItemId("shelter/tent"), 2024)).rejects.toThrow();
    await expect(domain.assignItem("bin", "bad/id", 2024)).rejects.toThrow();
    expect(packing.placements.unpack).not.toHaveBeenCalled();
    expect(packing.placements.place).not.toHaveBeenCalled();
  });
});
