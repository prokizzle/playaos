import { db } from "@playa-os/db/client";
import { memberPackingItems, packingListCategories, packingListItems } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { and, asc, count, eq, ne } from "drizzle-orm";

import { PackingListAdmin } from "./packing-list-admin";

interface Category {
  id: string;
  name: string;
  sort_order: number;
}

interface Item {
  id: string;
  category_id: string;
  name: string;
  priority: string | null;
  notes: string | null;
  sort_order: number;
}

export default async function AdminPackingListPage() {
  const { orgId } = await requireAdminContext();

  // Get all categories
  const categoriesData = await db
    .select({
      id: packingListCategories.id,
      name: packingListCategories.name,
      sort_order: packingListCategories.sortOrder,
    })
    .from(packingListCategories)
    .where(eq(packingListCategories.orgId, orgId))
    .orderBy(asc(packingListCategories.sortOrder));

  const categories: Category[] = categoriesData.map((c) => ({
    ...c,
    sort_order: c.sort_order ?? 0,
  }));

  // Get all items with category info
  const itemsData = await db
    .select({
      id: packingListItems.id,
      category_id: packingListItems.categoryId,
      name: packingListItems.name,
      priority: packingListItems.priority,
      notes: packingListItems.notes,
      sort_order: packingListItems.sortOrder,
    })
    .from(packingListItems)
    .where(eq(packingListItems.orgId, orgId))
    .orderBy(asc(packingListItems.sortOrder));

  const items: Item[] = itemsData.map((i) => ({
    ...i,
    sort_order: i.sort_order ?? 0,
  }));

  // Count usage per item. Aggregated in SQL (GROUP BY) instead of fetching
  // one row per member packing item and counting in JS — keeps the page
  // O(distinct items) even for large orgs.
  const usageCountsData = await db
    .select({ item_id: memberPackingItems.itemId, n: count() })
    .from(memberPackingItems)
    .where(and(eq(memberPackingItems.orgId, orgId), ne(memberPackingItems.status, "review")))
    .groupBy(memberPackingItems.itemId);

  const usageMap = new Map<string, number>();
  for (const row of usageCountsData) {
    usageMap.set(row.item_id, Number(row.n));
  }

  const itemsWithUsage = items.map((item) => ({
    ...item,
    usage_count: usageMap.get(item.id) || 0,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Packing List</h1>
        <p className="text-base-content/60">Manage default packing list items for all members</p>
      </div>

      <PackingListAdmin categories={categories} items={itemsWithUsage} />
    </div>
  );
}
