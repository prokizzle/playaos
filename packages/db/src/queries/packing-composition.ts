import { and, count, eq, inArray, isNotNull, or, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { packingListCategories, packingListItems, personalItems } from "../schema/packing";
import {
  JOINABLE_PACKING_SOURCES,
  type JoinablePackingSource,
  PACKING_ITEM_CARD_ACTIONS,
  type PackingItemStatusValue,
  packingItemStatus,
  packingTemplateHidesOrg,
  packingTemplateHidesUser,
  packingTemplateItems,
  packingTemplateSourceJoinsUser,
} from "../schema/packing-template";
import { profiles } from "../schema/profiles";
import { canonicalPackingSlug, lockLiveCampItem } from "./packing-camp-lock";
import { loadPlacementMap, type ResolvedItemWithPlacement, withPlacements } from "./packing-placement";
import { type BaseItem, type LayerItem, type ResolvedItem, resolvePackingList } from "./packing-resolver";
import { type PackingShelterScope, resolveShelterType } from "./shelter-preference";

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
 * Set an item's have/need/nope/packed/camp_has status. Works identically for a base item, a camp
 * add, or a personal add — all three resolve to a slug (packing-resolver.ts), and this
 * table is keyed by slug rather than by which layer the item came from.
 */
export async function setPackingItemStatus(
  supabaseUserId: string,
  rawSlug: string,
  year: number,
  status: PackingItemStatusValue,
): Promise<boolean> {
  // Persist the canonical slug so delete-by-slug cleanup matches; a malformed `camp:` slug can
  // never reference a real item, so skip rather than write an unreachable row.
  // Returns false when the write was skipped (malformed slug or camp item gone), true when written.
  const slug = canonicalPackingSlug(rawSlug);
  if (slug === null) return false;
  const upsert = (executor: Pick<typeof dbAdmin, "insert">) =>
    executor
      .insert(packingItemStatus)
      .values({ supabaseUserId, slug, year, status })
      .onConflictDoUpdate({
        target: [packingItemStatus.supabaseUserId, packingItemStatus.slug, packingItemStatus.year],
        set: { status, updatedAt: sql`now()` },
      });
  if (!slug.startsWith("camp:")) {
    await upsert(dbAdmin);
    return true;
  }
  return dbAdmin.transaction(async (tx) => {
    // Skip when the camp item was deleted concurrently, so no orphan status row is left behind.
    if (!(await lockLiveCampItem(tx, slug))) return false;
    await upsert(tx);
    return true;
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
  /** Keys checklist status and placements; packing rows are per year (ADR-132). */
  year: number;
  /**
   * The shelters the shelter filter may read. Required so no caller falls back to a
   * year-only match: every shelter in an event year carries event_id (playa-0i3qp.11.5.12).
   */
  shelterScope: PackingShelterScope;
  shelter?: string | null;
}): Promise<ResolvedItemWithPlacement[]> {
  const shelter = await resolveShelterType({
    explicit: opts.shelter ?? null,
    supabaseUserId: opts.supabaseUserId ?? null,
    orgId: opts.orgId ?? null,
    scope: opts.shelterScope,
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
  const memberNotesBySlug = new Map<string, string | null>();
  if (opts.supabaseUserId) {
    const statusRows = await dbAdmin
      .select({
        slug: packingItemStatus.slug,
        status: packingItemStatus.status,
        memberNotes: packingItemStatus.memberNotes,
      })
      .from(packingItemStatus)
      .where(and(eq(packingItemStatus.supabaseUserId, opts.supabaseUserId), eq(packingItemStatus.year, opts.year)));
    for (const row of statusRows) {
      statusBySlug.set(row.slug, row.status);
      memberNotesBySlug.set(row.slug, row.memberNotes);
    }
  }

  const resolved = resolvePackingList({
    base,
    campAdds,
    personalAdds,
    hiddenByOrg,
    hiddenByUser,
    statusBySlug,
    memberNotesBySlug,
    shelter,
  });

  if (!opts.supabaseUserId) {
    return withPlacements(resolved, new Map());
  }
  const placementBySlug = await loadPlacementMap(opts.supabaseUserId, opts.year);
  return withPlacements(resolved, placementBySlug);
}

/** Filter the composed list by physical placement (in a container vs not). */
export async function listPackingByPlacement(opts: {
  supabaseUserId: string;
  year: number;
  shelter?: string | null;
  filter?: "packed" | "unpacked";
  containerId?: string;
}): Promise<ResolvedItemWithPlacement[]> {
  const items = await getResolvedPackingList({
    supabaseUserId: opts.supabaseUserId,
    orgId: null,
    year: opts.year,
    // No camp, so no single event to scope an assignment to: explicit shelter or the account preference.
    shelterScope: { kind: "none" },
    shelter: opts.shelter ?? null,
  });

  return items.filter((item) => {
    if (opts.containerId !== undefined && item.containerId !== opts.containerId) return false;
    if (opts.filter === "packed" && item.containerId === null) return false;
    if (opts.filter === "unpacked" && item.containerId !== null) return false;
    return true;
  });
}

/** Single packing-list row for MCP/ChatGPT item cards (interactive widgets). */
export interface PackingItemCard {
  kind: "packing_item";
  slug: string;
  name: string;
  category: string;
  notes: string | null;
  status: string | null;
  year: number;
  layer: string;
  hidden?: boolean;
  containerId?: string | null;
  containerName?: string | null;
  actions: Array<(typeof PACKING_ITEM_CARD_ACTIONS)[number]>;
}

export function toPackingItemCard(
  item: ResolvedItem,
  year: number,
  extras: { hidden?: boolean } = {},
): PackingItemCard {
  const placed = item as ResolvedItemWithPlacement;
  return {
    kind: "packing_item",
    slug: item.slug,
    name: item.name,
    category: item.category,
    notes: item.notes,
    status: item.status,
    year,
    layer: item.layer,
    ...(extras.hidden ? { hidden: true } : {}),
    ...(placed.containerId ? { containerId: placed.containerId, containerName: placed.containerName ?? null } : {}),
    actions: extras.hidden ? [] : [...PACKING_ITEM_CARD_ACTIONS],
  };
}

/**
 * Resolve one packing-list item by slug for the caller's personal view (no camp layer).
 * Returns null when the slug is unknown or filtered out (e.g. user-hidden) and no
 * fallback row exists in the template / personal layer.
 */
export async function getResolvedPackingItem(opts: {
  supabaseUserId: string;
  slug: string;
  year: number;
  shelter?: string | null;
  /** When true, still return a card for a user-hidden base/personal item. */
  includeHidden?: boolean;
}): Promise<ResolvedItemWithPlacement | null> {
  const list = await getResolvedPackingList({
    supabaseUserId: opts.supabaseUserId,
    orgId: null,
    year: opts.year,
    // No camp, so no single event to scope an assignment to: explicit shelter or the account preference.
    shelterScope: { kind: "none" },
    shelter: opts.shelter ?? null,
  });
  const hit = list.find((i) => i.slug === opts.slug);
  if (hit) return hit;
  if (!opts.includeHidden) return null;

  // Personal override of this base slug (notes/qty/unit) before falling back to the template row.
  const [personalOverride] = await dbAdmin
    .select()
    .from(personalItems)
    .where(and(eq(personalItems.supabaseUserId, opts.supabaseUserId), eq(personalItems.overridesSlug, opts.slug)))
    .limit(1);
  if (personalOverride) {
    return personalItemWithStatus(personalOverride, opts.supabaseUserId, opts.year);
  }

  // Hidden base template item (or shelter-filtered out): load template row + status.
  // Same source-join gate as getResolvedPackingList — curated is always allowed; other
  // source lists only when the caller has joined them (guessed community slugs stay dark).
  const [base] = await dbAdmin
    .select()
    .from(packingTemplateItems)
    .where(eq(packingTemplateItems.slug, opts.slug))
    .limit(1);
  if (base) {
    if (base.sourceList !== "curated") {
      const [join] = await dbAdmin
        .select({ sourceList: packingTemplateSourceJoinsUser.sourceList })
        .from(packingTemplateSourceJoinsUser)
        .where(
          and(
            eq(packingTemplateSourceJoinsUser.supabaseUserId, opts.supabaseUserId),
            eq(packingTemplateSourceJoinsUser.sourceList, base.sourceList),
          ),
        )
        .limit(1);
      if (!join) return null;
    }
    const [st] = await dbAdmin
      .select({ status: packingItemStatus.status, memberNotes: packingItemStatus.memberNotes })
      .from(packingItemStatus)
      .where(
        and(
          eq(packingItemStatus.supabaseUserId, opts.supabaseUserId),
          eq(packingItemStatus.slug, opts.slug),
          eq(packingItemStatus.year, opts.year),
        ),
      )
      .limit(1);
    const placementBySlug = await loadPlacementMap(opts.supabaseUserId, opts.year);
    const placement = placementBySlug.get(opts.slug);
    return {
      slug: base.slug,
      category: base.category,
      name: base.name,
      notes: base.notes,
      shelters: base.shelters ?? [],
      qty: base.qty,
      unit: base.unit,
      source: base.source,
      contested: base.contested,
      sortOrder: base.sortOrder ?? 0,
      sourceList: base.sourceList,
      layer: "global",
      status: st?.status ?? null,
      memberNotes: st?.memberNotes ?? null,
      containerId: placement?.containerId ?? null,
      containerName: placement?.containerName ?? null,
    };
  }

  if (opts.slug.startsWith("me:")) {
    const id = opts.slug.slice(3);
    const [row] = await dbAdmin
      .select()
      .from(personalItems)
      .where(and(eq(personalItems.id, id), eq(personalItems.supabaseUserId, opts.supabaseUserId)))
      .limit(1);
    if (!row) return null;
    return personalItemWithStatus(row, opts.supabaseUserId, opts.year);
  }

  return null;
}

async function personalItemWithStatus(
  row: {
    id: string;
    name: string;
    category: string;
    notes: string | null;
    qty: number;
    unit: string | null;
    overridesSlug: string | null;
  },
  supabaseUserId: string,
  year: number,
): Promise<ResolvedItemWithPlacement> {
  const personalSlug = row.overridesSlug ?? `me:${row.id}`;
  const [st] = await dbAdmin
    .select({ status: packingItemStatus.status, memberNotes: packingItemStatus.memberNotes })
    .from(packingItemStatus)
    .where(
      and(
        eq(packingItemStatus.supabaseUserId, supabaseUserId),
        eq(packingItemStatus.slug, personalSlug),
        eq(packingItemStatus.year, year),
      ),
    )
    .limit(1);
  const layer = toPersonalLayerItem(row);
  const placementBySlug = await loadPlacementMap(supabaseUserId, year);
  const placement = placementBySlug.get(layer.slug);
  // Overrides fold into the base slug and keep layer "global" (see packing-resolver).
  // Standalone personal adds (no overridesSlug) are layer "personal".
  return {
    slug: layer.slug,
    category: layer.category,
    name: layer.name,
    notes: layer.notes,
    shelters: layer.shelters,
    qty: layer.qty,
    unit: layer.unit,
    source: layer.source,
    contested: layer.contested,
    sortOrder: layer.sortOrder,
    layer: row.overridesSlug ? "global" : "personal",
    status: st?.status ?? null,
    memberNotes: st?.memberNotes ?? null,
    containerId: placement?.containerId ?? null,
    containerName: placement?.containerName ?? null,
  };
}

/** Camp-layer add slug → packing_list_items.id. */
export function campItemIdFromSlug(slug: string): string | null {
  return slug.startsWith("camp:") ? slug.slice("camp:".length) : null;
}

/** Personal-layer add slug → personal_items.id. */
export function personalItemIdFromSlug(slug: string): string | null {
  return slug.startsWith("me:") ? slug.slice("me:".length) : null;
}

/**
 * How many members in this org have a packing_item_status row for each slug in `year`. A row
 * exists only after the member set a status.
 *
 * Status is personal and per year, not per camp (ADR-071, playa-0i3qp.11.64), so a member's rows
 * for another camp's items sit in the same table. Count only what belongs to this org's list: base
 * slugs, plus `camp:` slugs whose camp item is this org's. A `me:` slug is a personal add and
 * never counted; a `camp:` slug of another org's item is never counted.
 */
export async function countPackingStatusBySlug(orgId: string, year: number): Promise<Map<string, number>> {
  const isBaseSlug = sql`(${packingItemStatus.slug} not ilike 'camp:%' and ${packingItemStatus.slug} not ilike 'me:%')`;
  // A join, not a correlated EXISTS under the OR: the equality on the slug expression lets the
  // planner hash this org's items once. The item id is unique, so a status row matches at most once.
  const rows = await dbAdmin
    .select({ slug: packingItemStatus.slug, n: count() })
    .from(packingItemStatus)
    .innerJoin(profiles, and(eq(profiles.supabaseUserId, packingItemStatus.supabaseUserId), eq(profiles.orgId, orgId)))
    .leftJoin(
      packingListItems,
      and(
        eq(packingListItems.orgId, orgId),
        sql`lower(${packingItemStatus.slug}) = 'camp:' || ${packingListItems.id}::text`,
      ),
    )
    .where(and(eq(packingItemStatus.year, year), or(isBaseSlug, isNotNull(packingListItems.id))))
    .groupBy(packingItemStatus.slug);

  return new Map(rows.map((row) => [row.slug, Number(row.n)]));
}
