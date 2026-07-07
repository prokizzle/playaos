import { dbAdmin } from "@playa-os/db/client";
import {
  memberCustomPackingItems,
  memberPackingItems,
  packingListCategories,
  packingListItems,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { Card } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";

import { PackingList } from "./packing-list";

/**
 * Map legacy packing statuses to the new set during the deploy window, before
 * migration 20260617050000 normalizes existing rows: review → need, camp_has → have.
 * Keeps the UI from ever receiving an unknown status.
 */
function normalizeStatus(status: string): string {
  if (status === "review") return "need";
  if (status === "camp_has") return "have";
  return status;
}

interface Category {
  id: string;
  name: string;
  sort_order: number;
}

interface Item {
  id: string;
  category_id: string;
  name: string;
  notes: string | null;
  sort_order: number;
}

export default async function MemberPackingPage() {
  const { profileId, orgId } = await requireOrgContext();

  const year = await getActiveCampYear(orgId);

  // Get all categories
  const categoriesRaw = await dbAdmin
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
  const itemsRaw = await dbAdmin
    .select({
      id: packingListItems.id,
      categoryId: packingListItems.categoryId,
      name: packingListItems.name,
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
    notes: i.notes,
    sort_order: i.sortOrder ?? 0,
  }));

  // Get member's progress on items
  const memberItemsRaw = await dbAdmin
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
  const customItemsRaw = await dbAdmin
    .select({
      id: memberCustomPackingItems.id,
      categoryId: memberCustomPackingItems.categoryId,
      name: memberCustomPackingItems.name,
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
  const statusMap = new Map(memberItemsRaw.map((mi) => [mi.itemId, normalizeStatus(mi.status)]));

  // Transform items with their status
  const itemsWithStatus = items.map((item) => ({
    ...item,
    status: statusMap.get(item.id) || "need",
    isCustom: false,
  }));

  // Add custom items
  const customItemsWithFlag = customItemsRaw.map((item) => ({
    id: item.id,
    category_id: item.categoryId,
    name: item.name,
    notes: item.notes,
    sort_order: 999,
    status: normalizeStatus(item.status),
    isCustom: true,
  }));

  const allItems = [...itemsWithStatus, ...customItemsWithFlag];

  return (
    <div className="container space-y-6 py-6">
      <div>
        <h1 className="font-bold text-2xl">Packing List</h1>
        <p className="text-base-content/60">Track your Burning Man packing progress</p>
      </div>

      <Card>
        <PackingList categories={categories} items={allItems} />
      </Card>
    </div>
  );
}
