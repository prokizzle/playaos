import { eq } from "drizzle-orm";

import { dbAdmin } from "../client";
import type { Tx } from "../plan-limits";
import { checklistCategories, checklistItems } from "../schema/schema";
import { DEFAULT_CHECKLIST } from "./default-checklist";

/**
 * Seeds an org's default checklist (categories + task items). Called once at
 * org creation; the org can edit its own copy afterwards.
 */
export async function seedDefaultChecklist(orgId: string, tx?: Tx): Promise<void> {
  if (DEFAULT_CHECKLIST.length === 0) return;
  const client = tx ?? dbAdmin;
  // Idempotent: there is no unique constraint on (org_id, name), so guard
  // against re-seeding an org that already has a checklist.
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
