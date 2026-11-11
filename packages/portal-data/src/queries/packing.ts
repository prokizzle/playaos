import {
  campItemIdFromSlug,
  countPackingStatusBySlug,
  createPersonalItem,
  deletePersonalItem,
  getResolvedPackingList,
  type PackingShelterScope,
  personalItemIdFromSlug,
  type ResolvedItemWithPlacement,
  setPackingItemStatus,
  unpackAllForYear,
} from "@playa-os/db";

export type { PackingShelterScope };
export {
  campItemIdFromSlug,
  countPackingStatusBySlug,
  createPersonalItem,
  deletePersonalItem,
  getResolvedPackingList,
  personalItemIdFromSlug,
  setPackingItemStatus,
  unpackAllForYear,
};

/**
 * True when `slug` is on the caller's composed packing list for that year.
 *
 * `shelter` must match whatever view produced the write. The resolver filters
 * base items by shelter (`matchesShelter`), so validating without it resolves
 * the caller's *assigned* shelter and would reject an item they can legitimately
 * see under an explicit override — a yurt-only item is absent from a tent
 * member's default list even while they are looking at the yurt view. Omit it
 * only when the caller had no override either.
 */
export async function isKnownPackingSlug(opts: {
  supabaseUserId: string;
  orgId: string;
  year: number;
  /** The same scope as the view that produced the write, for the same reason as `shelter`. */
  shelterScope: PackingShelterScope;
  slug: string;
  shelter?: string | null;
}): Promise<boolean> {
  const items = await getResolvedPackingList({
    supabaseUserId: opts.supabaseUserId,
    orgId: opts.orgId,
    year: opts.year,
    shelterScope: opts.shelterScope,
    shelter: opts.shelter ?? null,
  });
  return items.some((item) => item.slug === opts.slug);
}

export interface PortalPackingCategory {
  id: string;
  name: string;
  sortOrder: number;
}

export interface PortalPackingItem {
  id: string;
  categoryId: string;
  name: string;
  notes: string | null;
  memberNotes: string | null;
  sortOrder: number;
  status: string;
  isCustom: boolean;
  layer: ResolvedItemWithPlacement["layer"];
}

/** Shape the composed list for the member packing page and /api/member/packing. */
export function toPortalPackingList(items: ResolvedItemWithPlacement[]): {
  categories: PortalPackingCategory[];
  items: PortalPackingItem[];
} {
  const seen = new Set<string>();
  const categories: PortalPackingCategory[] = [];
  for (const item of items) {
    if (seen.has(item.category)) continue;
    seen.add(item.category);
    categories.push({ id: item.category, name: item.category, sortOrder: categories.length });
  }

  return {
    categories,
    items: items.map((item) => ({
      id: item.slug,
      categoryId: item.category,
      name: item.name,
      notes: item.notes,
      memberNotes: item.memberNotes,
      sortOrder: item.sortOrder,
      status: item.status ?? "need",
      isCustom: item.layer === "personal",
      layer: item.layer,
    })),
  };
}
