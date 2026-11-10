import {
  campItemIdFromSlug,
  canonicalPackingSlug,
  countPackingStatusBySlug,
  packingCampItemLockKey,
} from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  memberCustomPackingItems,
  packingItemPlacements,
  packingItemStatus,
  packingListCategories,
  packingListItems,
  packingTemplateItems,
} from "@playa-os/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { and, asc, eq, sql } from "drizzle-orm";

/**
 * Camp packing-layer writes (PLA-1204).
 *
 * These own the org-scoped Drizzle for `packing_list_categories` /
 * `packing_list_items` so portal admin actions and `/api/v1` stay thin
 * (ADR-054 / PLA-903). Item identity on the public API is the **slug**
 * (`overrides_slug`, or `camp:<uuid>` for standalone camp adds) — never the
 * row uuid as the published key (ADR-071).
 */

export interface PackingCampCategoryInput {
  name: string;
  sortOrder?: number;
}

export interface PackingCampItemInput {
  categoryId: string;
  name: string;
  notes?: string | null;
  sortOrder?: number;
}

export interface PackingCampItemRow {
  /** Published identity: overrides_slug, or `camp:<id>` when null. */
  slug: string;
  id: string;
  categoryId: string;
  categoryName: string;
  name: string;
  notes: string | null;
  sortOrder: number;
  overridesSlug: string | null;
}

export interface PackingCampCategoryRow {
  id: string;
  name: string;
  sortOrder: number;
}

export interface PackingCampAdminList {
  categories: PackingCampCategoryRow[];
  items: Array<PackingCampItemRow & { usageCount: number }>;
  year: number;
}

function publishedSlug(row: { id: string; overridesSlug: string | null }): string {
  return row.overridesSlug ?? `camp:${row.id}`;
}

function canonicalCampSlug(slug: string): string {
  const canonical = canonicalPackingSlug(slug);
  if (canonical === null) throw new ValidationError("camp: slug must use a UUID id");
  return canonical;
}

async function assertCategoryBelongsToOrg(categoryId: string, orgId: string): Promise<void> {
  if (!categoryId) {
    throw new ValidationError("categoryId is required");
  }
  const row = await dbAdmin.query.packingListCategories.findFirst({
    where: and(eq(packingListCategories.id, categoryId), eq(packingListCategories.orgId, orgId)),
    columns: { id: true },
  });
  if (!row) {
    throw new NotFoundError("Packing list category", categoryId);
  }
}

export async function createPackingCategory(orgId: string, input: PackingCampCategoryInput): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`packing-category:${orgId}:${input.name}`}))`);
    const existing = await tx.query.packingListCategories.findFirst({
      where: and(eq(packingListCategories.orgId, orgId), eq(packingListCategories.name, input.name)),
      columns: { id: true },
    });
    if (existing) throw new ConflictError("Packing list category name already exists");
    await tx.insert(packingListCategories).values({
      name: input.name,
      sortOrder: input.sortOrder ?? 0,
      orgId,
    });
  });
}

export async function updatePackingCategory(orgId: string, id: string, input: PackingCampCategoryInput): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`packing-category:${orgId}:${input.name}`}))`);
    await tx.execute(
      sql`select id from public.packing_list_categories where id = ${id} and org_id = ${orgId} for update`,
    );
    const category = await tx.query.packingListCategories.findFirst({
      where: and(eq(packingListCategories.id, id), eq(packingListCategories.orgId, orgId)),
      columns: { id: true },
    });
    if (!category) throw new NotFoundError("Packing list category", id);
    const duplicate = await tx.query.packingListCategories.findFirst({
      where: and(eq(packingListCategories.orgId, orgId), eq(packingListCategories.name, input.name)),
      columns: { id: true },
    });
    if (duplicate && duplicate.id !== id) throw new ConflictError("Packing list category name already exists");
    await tx
      .update(packingListCategories)
      .set({ name: input.name, ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}) })
      .where(and(eq(packingListCategories.id, id), eq(packingListCategories.orgId, orgId)));
  });
}

export async function deletePackingCategory(orgId: string, categoryId: string): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    // Lock parent row so concurrent item inserts (which take an FK key-share
    // lock) serialize before the emptiness check and cascade delete.
    await tx.execute(
      sql`select id from public.packing_list_categories where id = ${categoryId} and org_id = ${orgId} for update`,
    );
    const category = await tx.query.packingListCategories.findFirst({
      where: and(eq(packingListCategories.id, categoryId), eq(packingListCategories.orgId, orgId)),
      columns: { id: true },
    });
    if (!category) throw new NotFoundError("Packing list category", categoryId);
    const existingItem = await tx.query.packingListItems.findFirst({
      where: and(eq(packingListItems.categoryId, categoryId), eq(packingListItems.orgId, orgId)),
      columns: { id: true },
    });
    const existingCustomItem = await tx.query.memberCustomPackingItems.findFirst({
      where: and(eq(memberCustomPackingItems.categoryId, categoryId), eq(memberCustomPackingItems.orgId, orgId)),
      columns: { id: true },
    });
    if (existingItem || existingCustomItem) throw new ConflictError("Cannot delete a category that still has items");
    await tx
      .delete(packingListCategories)
      .where(and(eq(packingListCategories.id, categoryId), eq(packingListCategories.orgId, orgId)));
  });
}

export async function createPackingCampItem(orgId: string, input: PackingCampItemInput): Promise<{ id: string }> {
  await assertCategoryBelongsToOrg(input.categoryId, orgId);
  const [row] = await dbAdmin
    .insert(packingListItems)
    .values({
      categoryId: input.categoryId,
      name: input.name,
      notes: input.notes ?? null,
      sortOrder: input.sortOrder ?? 0,
      orgId,
    })
    .returning({ id: packingListItems.id });
  if (!row) throw new Error("createPackingCampItem: insert returned no row");
  return row;
}

export async function updatePackingCampItem(orgId: string, id: string, input: PackingCampItemInput): Promise<void> {
  await assertCategoryBelongsToOrg(input.categoryId, orgId);
  await dbAdmin
    .update(packingListItems)
    .set({
      categoryId: input.categoryId,
      name: input.name,
      notes: input.notes ?? null,
      sortOrder: input.sortOrder ?? 0,
    })
    .where(and(eq(packingListItems.id, id), eq(packingListItems.orgId, orgId)));
}

type CampItemTarget = { kind: "id"; id: string } | { kind: "slug"; slug: string };

async function lockCampItemKey(tx: Pick<typeof dbAdmin, "execute">, slug: string, orgId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${packingCampItemLockKey(slug, orgId)}))`);
}

/**
 * Shared delete path: takes the same advisory lock as status/placement writes and the upsert,
 * removes the row, and for standalone camp items also removes tracking rows (never for overrides).
 * Returns false when no such item exists in the org.
 */
async function deleteCampItem(orgId: string, target: CampItemTarget): Promise<boolean> {
  const slug = target.kind === "slug" ? target.slug : canonicalPackingSlug(`camp:${target.id}`);
  // A non-uuid id can match no row (and would fail the uuid cast), so there is nothing to delete.
  if (slug === null) return false;
  const campId = campItemIdFromSlug(slug);
  return dbAdmin.transaction(async (tx) => {
    // Match the upsert lock so delete and recreation cannot race on one slug.
    await lockCampItemKey(tx, slug, orgId);
    const item = await tx.query.packingListItems.findFirst({
      where: and(
        eq(packingListItems.orgId, orgId),
        campId ? eq(packingListItems.id, campId) : eq(packingListItems.overridesSlug, slug),
      ),
      columns: { id: true, overridesSlug: true },
    });
    if (!item) return false;
    if (target.kind === "slug" && campId && item.overridesSlug) {
      throw new ConflictError("camp:<uuid> cannot target a template-override row");
    }
    // Deleting an override by id: also hold the override slug's key so a concurrent upsert of it serializes.
    if (item.overridesSlug) await lockCampItemKey(tx, item.overridesSlug, orgId);
    await tx.delete(packingListItems).where(and(eq(packingListItems.id, item.id), eq(packingListItems.orgId, orgId)));
    if (item.overridesSlug === null) {
      // camp:<uuid> is globally unique; remove former members' rows too, across all years.
      const trackedSlug = `camp:${item.id}`;
      // Placements before statuses: the placement writers' lock order (steps 3-4 in
      // packing-placement.ts). The reverse deadlocked against unpackAllForYear, which holds a
      // placement while it waits for that slug's status (playa-0i3qp.11.64).
      await tx.delete(packingItemPlacements).where(eq(packingItemPlacements.slug, trackedSlug));
      await tx.delete(packingItemStatus).where(eq(packingItemStatus.slug, trackedSlug));
    }
    return true;
  });
}

/** Delete by row id. A missing item is a no-op. */
export async function deletePackingCampItem(orgId: string, itemId: string): Promise<void> {
  await deleteCampItem(orgId, { kind: "id", id: itemId });
}

/** Delete by published slug. Standalone camp items also own tracking rows; template overrides do not. */
export async function deletePackingCampItemBySlug(orgId: string, inputSlug: string): Promise<void> {
  const slug = canonicalCampSlug(inputSlug);
  if (!(await deleteCampItem(orgId, { kind: "slug", slug }))) throw new NotFoundError("Packing list item", slug);
}

/** Camp-layer rows for the org, with published slug identity. */
export async function listPackingCampItems(orgId: string): Promise<PackingCampItemRow[]> {
  const rows = await dbAdmin
    .select({
      id: packingListItems.id,
      categoryId: packingListItems.categoryId,
      categoryName: packingListCategories.name,
      name: packingListItems.name,
      notes: packingListItems.notes,
      sortOrder: packingListItems.sortOrder,
      overridesSlug: packingListItems.overridesSlug,
    })
    .from(packingListItems)
    .innerJoin(
      packingListCategories,
      and(eq(packingListCategories.id, packingListItems.categoryId), eq(packingListCategories.orgId, orgId)),
    )
    .where(eq(packingListItems.orgId, orgId))
    .orderBy(asc(packingListCategories.sortOrder), asc(packingListItems.sortOrder), asc(packingListItems.name));

  return rows.map((row) => ({
    ...row,
    notes: row.notes ?? null,
    sortOrder: row.sortOrder ?? 0,
    slug: publishedSlug(row),
  }));
}

/** Admin projection: keep empty categories and enrich camp items with member status usage. */
export async function listPackingCampAdmin(orgId: string, year: number): Promise<PackingCampAdminList> {
  const [categories, items, counts] = await Promise.all([
    dbAdmin
      .select({
        id: packingListCategories.id,
        name: packingListCategories.name,
        sortOrder: packingListCategories.sortOrder,
      })
      .from(packingListCategories)
      .where(eq(packingListCategories.orgId, orgId))
      .orderBy(asc(packingListCategories.sortOrder), asc(packingListCategories.name)),
    listPackingCampItems(orgId),
    countPackingStatusBySlug(orgId, year),
  ]);

  return {
    categories: categories.map((category) => ({ ...category, sortOrder: category.sortOrder ?? 0 })),
    items: items.map((item) => ({ ...item, usageCount: counts.get(item.slug) ?? 0 })),
    year,
  };
}

export interface UpsertPackingCampItemInput {
  /** Published identity — overrides_slug or `camp:<uuid>`. */
  slug: string;
  name: string;
  /** Category name; must already exist in the camp layer. */
  category: string;
  notes?: string | null;
  sortOrder?: number;
}

/**
 * Upsert a camp-layer item by slug.
 *
 * - `camp:<uuid>`: standalone camp add (identity preserved on insert).
 * - Otherwise: must match a `packing_template_items.slug`; stored as
 *   `overrides_slug`. The resolver keeps the template name, so the row name
 *   is taken from the template (request `name` must match).
 *
 * Concurrent override upserts for the same org+slug are serialized with a
 * transaction advisory lock so two writers cannot insert duplicate overrides.
 */
export async function upsertPackingCampItem(
  orgId: string,
  input: UpsertPackingCampItemInput,
): Promise<PackingCampItemRow> {
  const slug = canonicalCampSlug(input.slug.trim());
  if (!slug) throw new ValidationError("slug is required");
  const campId = campItemIdFromSlug(slug);

  let templateName: string | null = null;
  if (!campId) {
    const template = await dbAdmin.query.packingTemplateItems.findFirst({
      where: and(eq(packingTemplateItems.slug, slug), eq(packingTemplateItems.sourceList, "curated")),
      columns: { slug: true, name: true },
    });
    if (!template) {
      throw new ValidationError("Unknown curated packing template slug — use camp:<uuid> for standalone camp items");
    }
    if (input.name !== template.name) {
      throw new ValidationError("Override name must match the template item name");
    }
    templateName = template.name;
  }

  return dbAdmin.transaction(async (tx) => {
    await lockCampItemKey(tx, slug, orgId);

    // Resolve category inside the txn under row lock so a concurrent delete
    // cannot land between the existence check and the item write (FK → 500).
    const categories = await tx
      .select({ id: packingListCategories.id, name: packingListCategories.name })
      .from(packingListCategories)
      .where(and(eq(packingListCategories.orgId, orgId), eq(packingListCategories.name, input.category)))
      .for("update");
    if (categories.length === 0) throw new NotFoundError("Packing list category", input.category);
    if (categories.length > 1) {
      throw new ConflictError("Ambiguous category name — rename duplicates before upserting by name");
    }
    const category = categories[0];
    if (!category) throw new NotFoundError("Packing list category", input.category);

    const existing = campId
      ? await tx.query.packingListItems.findFirst({
          where: and(eq(packingListItems.id, campId), eq(packingListItems.orgId, orgId)),
        })
      : await tx.query.packingListItems.findFirst({
          where: and(eq(packingListItems.overridesSlug, slug), eq(packingListItems.orgId, orgId)),
        });

    if (campId && existing?.overridesSlug) {
      throw new ConflictError("camp:<uuid> cannot target a template-override row");
    }

    const values = {
      categoryId: category.id,
      name: templateName ?? input.name,
      notes: input.notes ?? null,
      sortOrder: input.sortOrder ?? 0,
      // Standalone camp:uuid rows keep overrides_slug null; template overrides set it.
      overridesSlug: campId ? null : slug,
    };

    let id: string;
    if (existing) {
      await tx
        .update(packingListItems)
        .set(values)
        .where(and(eq(packingListItems.id, existing.id), eq(packingListItems.orgId, orgId)));
      id = existing.id;
    } else {
      // Preserve client-supplied camp:<uuid> identity so a retry with the same
      // slug cannot create a second row under a different uuid.
      const [row] = await tx
        .insert(packingListItems)
        .values(campId ? { ...values, orgId, id: campId } : { ...values, orgId })
        .returning({ id: packingListItems.id });
      if (!row) throw new Error("upsertPackingCampItem: insert returned no row");
      id = row.id;
    }

    return {
      id,
      slug: publishedSlug({ id, overridesSlug: values.overridesSlug }),
      categoryId: category.id,
      categoryName: category.name,
      name: values.name,
      notes: values.notes,
      sortOrder: values.sortOrder,
      overridesSlug: values.overridesSlug,
    };
  });
}
