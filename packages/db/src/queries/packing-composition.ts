import { and, eq, inArray, or, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { packingListCategories, packingListItems, personalItems } from "../schema/packing";
import {
  JOINABLE_PACKING_SOURCES,
  type JoinablePackingSource,
  type PackingItemStatusValue,
  packingItemStatus,
  packingTemplateHidesOrg,
  packingTemplateHidesUser,
  packingTemplateItems,
  packingTemplateSourceJoinsUser,
} from "../schema/packing-template";
import { type BaseItem, type LayerItem, type ResolvedItem, resolvePackingList } from "./packing-resolver";
import { resolveShelterType } from "./shelter-preference";

/**
 * Remove an item from the caller's own resolved view. `slug` names any layer's identity —
 * a base item's real slug, or a camp/personal add's synthetic `camp:<uuid>` / `me:<uuid>` —
 * since the resolver checks `hiddenByUser` against all three (packing-resolver.ts). No
 * existence check: hides carry no FK to a slug, so hiding a slug that doesn't exist (yet, or
 * ever) is a harmless no-op, matching an unhide of something never hidden.
 */
export async function hidePackingItem(supabaseUserId: string, slug: string): Promise<void> {
  await dbAdmin
    .insert(packingTemplateHidesUser)
    .values({ supabaseUserId, slug })
    .onConflictDoNothing({ target: [packingTemplateHidesUser.supabaseUserId, packingTemplateHidesUser.slug] });
}

/** Undo `hidePackingItem` — the item reappears in the caller's resolved view. */
export async function unhidePackingItem(supabaseUserId: string, slug: string): Promise<void> {
  await dbAdmin
    .delete(packingTemplateHidesUser)
    .where(and(eq(packingTemplateHidesUser.supabaseUserId, supabaseUserId), eq(packingTemplateHidesUser.slug, slug)));
}

/**
 * Opt into an additional packing-template source. `source` excludes 'curated' at the type
 * level (JoinablePackingSource) — it's always included and there is nothing to join.
 */
export async function joinPackingSource(supabaseUserId: string, source: JoinablePackingSource): Promise<void> {
  await dbAdmin
    .insert(packingTemplateSourceJoinsUser)
    .values({ supabaseUserId, sourceList: source })
    .onConflictDoNothing({
      target: [packingTemplateSourceJoinsUser.supabaseUserId, packingTemplateSourceJoinsUser.sourceList],
    });
}

/** Undo `joinPackingSource` — that source's items stop appearing in the caller's resolved view. */
export async function leavePackingSource(supabaseUserId: string, source: JoinablePackingSource): Promise<void> {
  await dbAdmin
    .delete(packingTemplateSourceJoinsUser)
    .where(
      and(
        eq(packingTemplateSourceJoinsUser.supabaseUserId, supabaseUserId),
        eq(packingTemplateSourceJoinsUser.sourceList, source),
      ),
    );
}

/** Every joinable source and whether the caller has joined it. Data only — no display text. */
export async function listPackingSources(
  supabaseUserId: string,
): Promise<Array<{ source: JoinablePackingSource; joined: boolean }>> {
  const joined = new Set(
    (
      await dbAdmin
        .select({ sourceList: packingTemplateSourceJoinsUser.sourceList })
        .from(packingTemplateSourceJoinsUser)
        .where(eq(packingTemplateSourceJoinsUser.supabaseUserId, supabaseUserId))
    ).map((r) => r.sourceList),
  );
  return JOINABLE_PACKING_SOURCES.map((source) => ({ source, joined: joined.has(source) }));
}

/**
 * Set an item's have/need/nope/packed status. Works identically for a base item, a camp
 * add, or a personal add — all three resolve to a slug (packing-resolver.ts), and this
 * table is keyed by slug rather than by which layer the item came from.
 */
export async function setPackingItemStatus(
  supabaseUserId: string,
  slug: string,
  year: number,
  status: PackingItemStatusValue,
): Promise<void> {
  await dbAdmin
    .insert(packingItemStatus)
    .values({ supabaseUserId, slug, year, status })
    .onConflictDoUpdate({
      target: [packingItemStatus.supabaseUserId, packingItemStatus.slug, packingItemStatus.year],
      set: { status, updatedAt: sql`now()` },
    });
}

/** The base list alone, shelter-filtered. Used by the public API and the anonymous MCP tool. */
export async function getPackingTemplate(shelter: string | null): Promise<ResolvedItem[]> {
  const base = (await dbAdmin
    .select()
    .from(packingTemplateItems)
    .where(eq(packingTemplateItems.sourceList, "curated"))
    .orderBy(packingTemplateItems.sortOrder)) as BaseItem[];
  return resolvePackingList({
    base,
    campAdds: [],
    personalAdds: [],
    hiddenByOrg: new Set(),
    hiddenByUser: new Set(),
    statusBySlug: new Map(),
    shelter,
  });
}

/** Maps a camp_list_items row (joined to its category name) into resolver shape. */
function toCampLayerItem(row: {
  id: string;
  name: string;
  notes: string | null;
  sortOrder: number | null;
  overridesSlug: string | null;
  categoryName: string;
}): LayerItem {
  return {
    slug: row.overridesSlug ?? `camp:${row.id}`,
    category: row.categoryName,
    name: row.name,
    notes: row.notes,
    shelters: [],
    qty: null,
    unit: null,
    source: null,
    contested: null,
    sortOrder: row.sortOrder ?? 0,
    overridesSlug: row.overridesSlug,
  };
}

/** Maps a personal_items row into resolver shape. `category` is a plain text column here, no join needed. */
function toPersonalLayerItem(row: {
  id: string;
  name: string;
  category: string;
  notes: string | null;
  qty: number;
  unit: string | null;
  overridesSlug: string | null;
}): LayerItem {
  return {
    slug: row.overridesSlug ?? `me:${row.id}`,
    category: row.category,
    name: row.name,
    notes: row.notes,
    shelters: [],
    qty: row.qty,
    unit: row.unit,
    source: null,
    contested: null,
    sortOrder: 0,
    overridesSlug: row.overridesSlug,
  };
}

/**
 * The full three-layer view. Every layer is optional: an anonymous caller gets the
 * base alone, a signed-in caller with no camp gets base + personal, and a camp
 * member gets all three.
 */
export async function getResolvedPackingList(opts: {
  supabaseUserId?: string | null;
  orgId?: string | null;
  year: number;
  shelter?: string | null;
}): Promise<ResolvedItem[]> {
  const shelter = await resolveShelterType({
    explicit: opts.shelter ?? null,
    supabaseUserId: opts.supabaseUserId ?? null,
    orgId: opts.orgId ?? null,
    year: opts.year,
  });

  const joinedSources = opts.supabaseUserId
    ? (
        await dbAdmin
          .select({ sourceList: packingTemplateSourceJoinsUser.sourceList })
          .from(packingTemplateSourceJoinsUser)
          .where(eq(packingTemplateSourceJoinsUser.supabaseUserId, opts.supabaseUserId))
      ).map((r) => r.sourceList)
    : [];

  const base = (await dbAdmin
    .select()
    .from(packingTemplateItems)
    .where(
      joinedSources.length > 0
        ? or(eq(packingTemplateItems.sourceList, "curated"), inArray(packingTemplateItems.sourceList, joinedSources))
        : eq(packingTemplateItems.sourceList, "curated"),
    )
    .orderBy(packingTemplateItems.sortOrder)) as BaseItem[];

  const campAdds: LayerItem[] = opts.orgId
    ? (
        await dbAdmin
          .select({
            id: packingListItems.id,
            name: packingListItems.name,
            notes: packingListItems.notes,
            sortOrder: packingListItems.sortOrder,
            overridesSlug: packingListItems.overridesSlug,
            categoryName: packingListCategories.name,
          })
          .from(packingListItems)
          .innerJoin(
            packingListCategories,
            and(eq(packingListItems.categoryId, packingListCategories.id), eq(packingListCategories.orgId, opts.orgId)),
          )
          .where(eq(packingListItems.orgId, opts.orgId))
      ).map(toCampLayerItem)
    : [];

  const personalAdds: LayerItem[] = opts.supabaseUserId
    ? (
        await dbAdmin
          .select({
            id: personalItems.id,
            name: personalItems.name,
            category: personalItems.category,
            notes: personalItems.notes,
            qty: personalItems.qty,
            unit: personalItems.unit,
            overridesSlug: personalItems.overridesSlug,
          })
          .from(personalItems)
          .where(eq(personalItems.supabaseUserId, opts.supabaseUserId))
      ).map(toPersonalLayerItem)
    : [];

  const hiddenByOrg = new Set(
    opts.orgId
      ? (
          await dbAdmin
            .select({ slug: packingTemplateHidesOrg.slug })
            .from(packingTemplateHidesOrg)
            .where(eq(packingTemplateHidesOrg.orgId, opts.orgId))
        ).map((r) => r.slug)
      : [],
  );

  const hiddenByUser = new Set(
    opts.supabaseUserId
      ? (
          await dbAdmin
            .select({ slug: packingTemplateHidesUser.slug })
            .from(packingTemplateHidesUser)
            .where(eq(packingTemplateHidesUser.supabaseUserId, opts.supabaseUserId))
        ).map((r) => r.slug)
      : [],
  );

  const statusBySlug = new Map<string, string>();
  if (opts.supabaseUserId) {
    const statusRows = await dbAdmin
      .select({ slug: packingItemStatus.slug, status: packingItemStatus.status })
      .from(packingItemStatus)
      .where(and(eq(packingItemStatus.supabaseUserId, opts.supabaseUserId), eq(packingItemStatus.year, opts.year)));
    for (const row of statusRows) statusBySlug.set(row.slug, row.status);
  }

  return resolvePackingList({ base, campAdds, personalAdds, hiddenByOrg, hiddenByUser, statusBySlug, shelter });
}
