import {
  campItemIdFromSlug,
  countPackingStatusBySlug,
  createPersonalItem,
  deletePersonalItem,
  getResolvedPackingList,
  personalItemIdFromSlug,
  type ResolvedItemWithPlacement,
  setPackingItemStatus,
} from "@playa-os/db";

export {
  campItemIdFromSlug,
  countPackingStatusBySlug,
  createPersonalItem,
  deletePersonalItem,
  getResolvedPackingList,
  personalItemIdFromSlug,
  setPackingItemStatus,
};

/** True when `slug` is on the caller's composed packing list for that year. */
export async function isKnownPackingSlug(opts: {
  supabaseUserId: string;
  orgId: string;
  year: number;
  slug: string;
}): Promise<boolean> {
  const items = await getResolvedPackingList({
    supabaseUserId: opts.supabaseUserId,
    orgId: opts.orgId,
    year: opts.year,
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
