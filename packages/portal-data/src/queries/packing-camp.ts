import { campItemIdFromSlug, countPackingStatusBySlug } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { packingListCategories, packingListItems, packingTemplateItems } from "@playa-os/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { and, asc, eq, sql } from "drizzle-orm";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  await dbAdmin.insert(packingListCategories).values({
    name: input.name,
    sortOrder: input.sortOrder ?? 0,
    orgId,
  });
}

export async function updatePackingCategory(orgId: string, id: string, input: PackingCampCategoryInput): Promise<void> {
  await dbAdmin
    .update(packingListCategories)
    .set({ name: input.name, sortOrder: input.sortOrder ?? 0 })
    .where(and(eq(packingListCategories.id, id), eq(packingListCategories.orgId, orgId)));
}

export async function deletePackingCategory(orgId: string, categoryId: string): Promise<void> {
  const existingItem = await dbAdmin.query.packingListItems.findFirst({
    where: and(eq(packingListItems.categoryId, categoryId), eq(packingListItems.orgId, orgId)),
    columns: { id: true },
  });
  if (existingItem) {
    throw new ConflictError("Cannot delete a category that still has items");
  }

  await dbAdmin
    .delete(packingListCategories)
    .where(and(eq(packingListCategories.id, categoryId), eq(packingListCategories.orgId, orgId)));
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

export async function deletePackingCampItem(orgId: string, itemId: string): Promise<void> {
  await dbAdmin.delete(packingListItems).where(and(eq(packingListItems.id, itemId), eq(packingListItems.orgId, orgId)));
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
  const slug = input.slug.trim();
  if (!slug) throw new ValidationError("slug is required");

  const campIdRaw = campItemIdFromSlug(slug);
  if (campIdRaw !== null && !UUID_PATTERN.test(campIdRaw)) {
    throw new ValidationError("camp: slug must use a UUID id");
  }
  const campId = campIdRaw;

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
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`packing-camp-item:${orgId}:${slug}`}))`);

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
