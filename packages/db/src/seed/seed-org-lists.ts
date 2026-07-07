import { eq } from "drizzle-orm";

import { dbAdmin } from "../client";
import type { Tx } from "../plan-limits";
import { checklistCategories, checklistItems, packingListCategories, packingListItems } from "../schema/schema";
import { DEFAULT_CHECKLIST } from "./default-checklist";
import { DEFAULT_PACKING_LIST } from "./default-packing-list";

/**
 * Seeds an org's default packing list (categories + packable items). Called
 * once at org creation; the org can edit its own copy afterwards. Accepts an
 * optional Drizzle transaction so createOrg can include it in one atomic block,
 * mirroring seedOrgAbilities.
 */
export async function seedDefaultPackingList(orgId: string, tx?: Tx): Promise<void> {
  if (DEFAULT_PACKING_LIST.length === 0) return;
  const client = tx ?? dbAdmin;
  // Idempotent: there is no unique constraint on (org_id, name), so guard
  // against re-seeding an org that already has a packing list.
  const existing = await client
    .select({ id: packingListCategories.id })
    .from(packingListCategories)
    .where(eq(packingListCategories.orgId, orgId))
    .limit(1);
  if (existing.length > 0) return;
  const inserted = await client
    .insert(packingListCategories)
    .values(DEFAULT_PACKING_LIST.map((category, index) => ({ orgId, name: category.name, sortOrder: index })))
    .returning({ id: packingListCategories.id, name: packingListCategories.name });
  const idByName = new Map(inserted.map((row) => [row.name, row.id]));
  const items = DEFAULT_PACKING_LIST.flatMap((category) => {
    const categoryId = idByName.get(category.name);
    if (!categoryId) return [];
    return category.items.map((item, index) => ({
      orgId,
      categoryId,
      name: item.name,
      notes: item.notes,
      sortOrder: index,
    }));
  });
  if (items.length > 0) await client.insert(packingListItems).values(items);
}

/**
 * Seeds an org's default checklist (categories + task items). Called once at
 * org creation; the org can edit its own copy afterwards.
 */
export async function seedDefaultChecklist(orgId: string, tx?: Tx): Promise<void> {
  if (DEFAULT_CHECKLIST.length === 0) return;
  const client = tx ?? dbAdmin;
  // Idempotent guard — see seedDefaultPackingList.
  const existing = await client
    .select({ id: checklistCategories.id })
    .from(checklistCategories)
    .where(eq(checklistCategories.orgId, orgId))
    .limit(1);
  if (existing.length > 0) return;
  const inserted = await client
    .insert(checklistCategories)
    .values(DEFAULT_CHECKLIST.map((category, index) => ({ orgId, name: category.name, sortOrder: index })))
    .returning({ id: checklistCategories.id, name: checklistCategories.name });
  const idByName = new Map(inserted.map((row) => [row.name, row.id]));
  const items = DEFAULT_CHECKLIST.flatMap((category) => {
    const categoryId = idByName.get(category.name);
    if (!categoryId) return [];
    return category.items.map((item, index) => ({
      orgId,
      categoryId,
      name: item.name,
      notes: item.notes,
      sortOrder: index,
    }));
  });
  if (items.length > 0) await client.insert(checklistItems).values(items);
}
