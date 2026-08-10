import { sql } from "drizzle-orm";

import { dbAdmin } from "../../client";
import type { Tx } from "../../plan-limits";
import { packingTemplateItems } from "../../schema/packing-template";
import { generateTemplateRows } from "./generator";

export type { CommunityPackingCategory, CommunityPackingItem } from "./community-source";
export { COMMUNITY_PACKING_LIST } from "./community-source";
export type { TemplateRow } from "./generator";
export { generateCommunityTemplateRows, generateTemplateRows, slugify } from "./generator";
export { PACKING_TEMPLATE_SOURCE } from "./source";

/**
 * Upserts the curated base by slug.
 *
 * Upsert rather than insert because this runs on every deploy that changes the
 * content: the slug is stable, so an edited note must update the existing row
 * rather than collide with it. Rows removed from the source are intentionally
 * left in place — deleting one would strand any hide or status keyed to its slug,
 * and retiring an item is a deliberate act, not a side effect of an edit.
 */
export async function seedPackingTemplate(tx?: Tx): Promise<void> {
  const client = tx ?? dbAdmin;
  const rows = generateTemplateRows();
  if (rows.length === 0) return;
  await client
    .insert(packingTemplateItems)
    .values(rows)
    .onConflictDoUpdate({
      target: packingTemplateItems.slug,
      // Never flip a community row to curated on a slug collision — slug is global
      // identity (ADR-071), so a clash means the generators diverged and we must
      // leave the existing row alone rather than silently rewrite source_list.
      setWhere: sql`${packingTemplateItems.sourceList} = 'curated'`,
      set: {
        category: sql`excluded.category`,
        name: sql`excluded.name`,
        notes: sql`excluded.notes`,
        shelters: sql`excluded.shelters`,
        qty: sql`excluded.qty`,
        unit: sql`excluded.unit`,
        source: sql`excluded.source`,
        contested: sql`excluded.contested`,
        sortOrder: sql`excluded.sort_order`,
        sourceList: sql`excluded.source_list`,
      },
    });
}
