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
    expect(packing.placements.list).toHaveBeenCalledWith({ year: 2024 });
  });
  it("uses canonical slug and explicit camp year for create, rename, place, delete and unpack", async () => {
    const { domain, packing } = fixture();
    const id = encodePackingItemId("shelter/tent");
    await domain.createBin(" Test ");
    await domain.updateBin("bin", " Renamed ");
    await domain.assignItem("bin", id);
    await domain.removeItem("bin", id);
    await domain.deleteBin("bin");
    expect(packing.containers.create).toHaveBeenCalledWith({ name: "Test", type: "other", year: 2024 });
    expect(packing.containers.update).toHaveBeenCalledWith("bin", { name: "Renamed", year: 2024 });
    expect(packing.placements.place).toHaveBeenCalledWith({ slug: "shelter/tent", containerId: "bin", year: 2024 });
    expect(packing.placements.unpack).toHaveBeenCalledWith({ slug: "shelter/tent", year: 2024 });
    expect(packing.containers.remove).toHaveBeenCalledWith("bin", { year: 2024 });
  });
  it("rejects mismatched assignments and malformed ids without unpacking an item", async () => {
    const { domain, packing } = fixture();
    await expect(domain.removeItem("other-bin", encodePackingItemId("shelter/tent"))).rejects.toThrow();
    await expect(domain.assignItem("bin", "bad/id")).rejects.toThrow();
    expect(packing.placements.unpack).not.toHaveBeenCalled();
    expect(packing.placements.place).not.toHaveBeenCalled();
  });
});
