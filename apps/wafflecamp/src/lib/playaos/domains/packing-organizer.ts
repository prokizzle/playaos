import type { PackingItem } from "@playaos/api-client";

import { NotFoundError, ValidationError } from "@/lib/errors/errors";

import { decodePackingItemId, encodePackingItemId } from "./member-packing";

export interface OrganizerBin {
  id: string;
  name: string;
  transport_type: string;
  itemCount: number;
}
export interface OrganizerItem {
  id: string;
  name: string;
  priority: null;
  isCustom: boolean;
  containerId: string | null;
}
export interface PackingOrganizerClient {
  packing: {
    list(): Promise<{ year: number }>;
    containers: {
      list(input: {
        year: number;
      }): Promise<{ containers: { id: string; name: string; itemCount: number }[]; year: number }>;
      create(input: { name: string; type: "other"; year: number }): Promise<unknown>;
      update(id: string, input: { name: string; year: number }): Promise<unknown>;
      remove(id: string, input: { year: number }): Promise<unknown>;
    };
    placements: {
      list(input: { year: number }): Promise<{ items: PackingItem[]; year: number }>;
      place(input: { slug: string; containerId: string; year: number }): Promise<unknown>;
      unpack(input: { slug: string; year: number }): Promise<unknown>;
    };
  };
}
export interface PackingOrganizerDomain {
  getList(): Promise<{ year: number; bins: OrganizerBin[]; items: OrganizerItem[] }>;
  createBin(name: string): Promise<void>;
  updateBin(id: string, name: string): Promise<void>;
  deleteBin(id: string): Promise<void>;
  assignItem(binId: string, encodedItemId: string): Promise<void>;
  removeItem(binId: string, encodedItemId: string): Promise<void>;
}

const nameOf = (name: string) => {
  if (!name.trim()) throw new ValidationError("Name is required");
  return name.trim();
};

/** Request callers supply a client already bound to the verified member token. */
export function buildPackingOrganizerDomain(getClient: () => PackingOrganizerClient): PackingOrganizerDomain {
  async function current() {
    const client = getClient();
    const { year } = await client.packing.list();
    return { client, year };
  }
  return {
    async getList() {
      const { client, year } = await current();
      const [containers, placements] = await Promise.all([
        client.packing.containers.list({ year }),
        client.packing.placements.list({ year }),
      ]);
      return {
        year,
        bins: containers.containers.map((bin) => ({ ...bin, transport_type: "" })),
        items: placements.items.map((item) => ({
          id: encodePackingItemId(item.slug),
          name: item.name,
          priority: null,
          isCustom: item.layer === "personal",
          containerId: item.containerId,
        })),
      };
    },
    async createBin(name) {
      const { client, year } = await current();
      await client.packing.containers.create({ name: nameOf(name), type: "other", year });
    },
    async updateBin(id, name) {
      const { client, year } = await current();
      await client.packing.containers.update(id, { name: nameOf(name), year });
    },
    async deleteBin(id) {
      const { client, year } = await current();
      await client.packing.containers.remove(id, { year });
    },
    async assignItem(binId, encodedItemId) {
      const slug = decodePackingItemId(encodedItemId);
      const { client, year } = await current();
      await client.packing.placements.place({ slug, containerId: binId, year });
    },
    async removeItem(binId, encodedItemId) {
      const slug = decodePackingItemId(encodedItemId);
      const { client, year } = await current();
      const { items } = await client.packing.placements.list({ year });
      if (!items.some((item) => item.slug === slug && item.containerId === binId))
        throw new NotFoundError("Item is not assigned to this bin");
      await client.packing.placements.unpack({ slug, year });
    },
  };
}
