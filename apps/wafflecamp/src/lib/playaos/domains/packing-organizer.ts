import type { PackingItem } from "@playaos/api-client";

import { NotFoundError, ValidationError } from "@/lib/errors/errors";

import type { EventSelectionScope } from "../event-selection";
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
    list(params?: { eventId?: string; year?: number }): Promise<{ year: number }>;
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
/**
 * The organizer is year-granular by design: containers and placements are keyed by camp year, and two
 * events in one year share it (playa-0i3qp.11.64). `getList` resolves that year from the shell's
 * selected event through `GET /packing`; each write takes the year the page rendered, so a submit
 * never re-reads an unscoped year (playa-0i3qp.11.140).
 */
export interface PackingOrganizerDomain {
  getList(scope?: EventSelectionScope): Promise<{ year: number; bins: OrganizerBin[]; items: OrganizerItem[] }>;
  createBin(name: string, year: number): Promise<void>;
  updateBin(id: string, name: string, year: number): Promise<void>;
  deleteBin(id: string, year: number): Promise<void>;
  assignItem(binId: string, encodedItemId: string, year: number): Promise<void>;
  removeItem(binId: string, encodedItemId: string, year: number): Promise<void>;
}

const nameOf = (name: string) => {
  if (!name.trim()) throw new ValidationError("Name is required");
  return name.trim();
};

/** Request callers supply a client already bound to the verified member token. */
export function buildPackingOrganizerDomain(getClient: () => PackingOrganizerClient): PackingOrganizerDomain {
  return {
    async getList(scope) {
      const client = getClient();
      // Without a selection the list is read unscoped, as before: the API's active camp year.
      const { year } = await (scope ? client.packing.list(scope) : client.packing.list());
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
    async createBin(name, year) {
      await getClient().packing.containers.create({ name: nameOf(name), type: "other", year });
    },
    async updateBin(id, name, year) {
      await getClient().packing.containers.update(id, { name: nameOf(name), year });
    },
    async deleteBin(id, year) {
      await getClient().packing.containers.remove(id, { year });
    },
    async assignItem(binId, encodedItemId, year) {
      const slug = decodePackingItemId(encodedItemId);
      await getClient().packing.placements.place({ slug, containerId: binId, year });
    },
    async removeItem(binId, encodedItemId, year) {
      const slug = decodePackingItemId(encodedItemId);
      const client = getClient();
      const { items } = await client.packing.placements.list({ year });
      if (!items.some((item) => item.slug === slug && item.containerId === binId))
        throw new NotFoundError("Item is not assigned to this bin");
      await client.packing.placements.unpack({ slug, year });
    },
  };
}
