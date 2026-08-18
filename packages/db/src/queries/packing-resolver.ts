export type PackingLayer = "global" | "camp" | "personal";

export interface BaseItem {
  slug: string;
  category: string;
  name: string;
  notes: string | null;
  shelters: string[];
  qty: number | null;
  unit: string | null;
  source: string | null;
  contested: string | null;
  sortOrder: number;
  /** Only set for base-layer items — which packing-template source this came from. */
  sourceList?: string;
}

/** A camp or personal row. `overridesSlug` set means it patches a base item. */
export interface LayerItem extends BaseItem {
  overridesSlug: string | null;
}

export interface ResolvedItem extends BaseItem {
  layer: PackingLayer;
  status: string | null;
  /** Per-user annotation from packing_item_status. Distinct from item `notes`. */
  memberNotes: string | null;
}

export interface ResolverInput {
  base: BaseItem[];
  campAdds: LayerItem[];
  personalAdds: LayerItem[];
  hiddenByOrg: Set<string>;
  hiddenByUser: Set<string>;
  statusBySlug: Map<string, string>;
  memberNotesBySlug?: Map<string, string | null>;
  /** Null means unknown — apply no shelter filter. */
  shelter: string | null;
}

/** An item is shown when it is universal, or when it names the caller's shelter. */
function matchesShelter(shelters: string[], shelter: string | null): boolean {
  if (shelter === null) return true;
  if (shelters.length === 0) return true;
  return shelters.includes(shelter);
}

/** Patch a base item with an override, ignoring any attempt to change `name`. */
function applyOverride(item: BaseItem, override: LayerItem | undefined): BaseItem {
  if (!override) return item;
  return {
    ...item,
    notes: override.notes ?? item.notes,
    qty: override.qty ?? item.qty,
    unit: override.unit ?? item.unit,
  };
}

/**
 * Merge the three layers.
 *
 *   resolved = (global - hidden) + camp adds + personal adds
 *
 * with notes/qty/unit taken from the highest layer that specifies them, and the
 * shelter filter applied last so that an override cannot smuggle in an item the
 * filter should have removed.
 */
export function resolvePackingList(input: ResolverInput): ResolvedItem[] {
  const campOverrides = new Map<string, LayerItem>();
  const personalOverrides = new Map<string, LayerItem>();
  for (const item of input.campAdds) if (item.overridesSlug) campOverrides.set(item.overridesSlug, item);
  for (const item of input.personalAdds) if (item.overridesSlug) personalOverrides.set(item.overridesSlug, item);

  const out: ResolvedItem[] = [];

  for (const item of input.base) {
    if (input.hiddenByOrg.has(item.slug) || input.hiddenByUser.has(item.slug)) continue;
    const withCamp = applyOverride(item, campOverrides.get(item.slug));
    const resolved = applyOverride(withCamp, personalOverrides.get(item.slug));
    out.push({
      ...resolved,
      layer: "global",
      status: input.statusBySlug.get(item.slug) ?? null,
      memberNotes: input.memberNotesBySlug?.get(item.slug) ?? null,
    });
  }

  for (const [items, layer] of [
    [input.campAdds, "camp"],
    [input.personalAdds, "personal"],
  ] as const) {
    for (const item of items) {
      if (item.overridesSlug) continue; // already folded into its base item above
      if (input.hiddenByUser.has(item.slug)) continue;
      out.push({
        ...item,
        layer,
        status: input.statusBySlug.get(item.slug) ?? null,
        memberNotes: input.memberNotesBySlug?.get(item.slug) ?? null,
      });
    }
  }

  return out.filter((item) => matchesShelter(item.shelters, input.shelter)).sort((a, b) => a.sortOrder - b.sortOrder);
}
