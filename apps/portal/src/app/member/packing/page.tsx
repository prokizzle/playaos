import { db } from "@playa-os/db/client";
import {
  memberCustomPackingItems,
  memberPackingItems,
  packingListCategories,
  packingListItems,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { and, asc, eq } from "drizzle-orm";

import { PackingList } from "./packing-list";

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

export default async function MemberPackingPage() {
  const { profileId, orgId } = await requireOrgContext();

  const year = new Date().getFullYear();

  // Get all categories
  const categoriesRaw = await db
    .select({
      id: packingListCategories.id,
      name: packingListCategories.name,
      sortOrder: packingListCategories.sortOrder,
    })
    .from(packingListCategories)
    .where(eq(packingListCategories.orgId, orgId))
    .orderBy(asc(packingListCategories.sortOrder));

  const categories: Category[] = categoriesRaw.map((c) => ({
    id: c.id,
    name: c.name,
    sort_order: c.sortOrder ?? 0,
  }));

  // Get all default items
  const itemsRaw = await db
    .select({
      id: packingListItems.id,
      categoryId: packingListItems.categoryId,
      name: packingListItems.name,
      priority: packingListItems.priority,
      notes: packingListItems.notes,
      sortOrder: packingListItems.sortOrder,
    })
    .from(packingListItems)
    .where(eq(packingListItems.orgId, orgId))
    .orderBy(asc(packingListItems.sortOrder));

  const items: Item[] = itemsRaw.map((i) => ({
    id: i.id,
    category_id: i.categoryId,
    name: i.name,
    priority: i.priority,
    notes: i.notes,
    sort_order: i.sortOrder ?? 0,
  }));

  // Get member's progress on items
  const memberItemsRaw = await db
    .select({
      itemId: memberPackingItems.itemId,
      status: memberPackingItems.status,
      memberNotes: memberPackingItems.memberNotes,
    })
    .from(memberPackingItems)
    .where(
      and(
        eq(memberPackingItems.userId, profileId),
        eq(memberPackingItems.year, year),
        eq(memberPackingItems.orgId, orgId),
      ),
    );

  // Get member's custom items
  const customItemsRaw = await db
    .select({
      id: memberCustomPackingItems.id,
      categoryId: memberCustomPackingItems.categoryId,
      name: memberCustomPackingItems.name,
      priority: memberCustomPackingItems.priority,
      status: memberCustomPackingItems.status,
      notes: memberCustomPackingItems.notes,
    })
    .from(memberCustomPackingItems)
    .where(
      and(
        eq(memberCustomPackingItems.userId, profileId),
        eq(memberCustomPackingItems.year, year),
        eq(memberCustomPackingItems.orgId, orgId),
      ),
    );

  // Build status map for quick lookup
  const statusMap = new Map(memberItemsRaw.map((mi) => [mi.itemId, mi.status]));

  // Transform items with their status
  const itemsWithStatus = items.map((item) => ({
    ...item,
    status: statusMap.get(item.id) || "review",
    isCustom: false,
  }));

  // Add custom items
  const customItemsWithFlag = customItemsRaw.map((item) => ({
    id: item.id,
    category_id: item.categoryId,
    name: item.name,
    priority: item.priority,
    notes: item.notes,
    sort_order: 999,
    status: item.status,
    isCustom: true,
  }));

  const allItems = [...itemsWithStatus, ...customItemsWithFlag];

  return (
    <div className="container space-y-6 py-6">
      <div>
        <h1 className="font-bold text-2xl">Packing List</h1>
        <p className="text-base-content/60">Track your Burning Man packing progress</p>
      </div>

      <SectionCard>
        <PackingList categories={categories} items={allItems} />
      </SectionCard>
    </div>
  );
}
