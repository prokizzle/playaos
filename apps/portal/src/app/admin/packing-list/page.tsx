import { dbAdmin } from "@playa-os/db/client";
import { packingListCategories } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import {
  campItemIdFromSlug,
  countPackingStatusBySlug,
  getResolvedPackingList,
} from "@playa-os/portal-data/queries/packing";
import { asc, eq } from "drizzle-orm";

import { requireEventFeature } from "@/lib/event-features";

import { PackingListAdmin } from "./packing-list-admin";

interface Category {
  id: string;
  name: string;
  sort_order: number;
  editable: boolean;
}

interface Item {
  id: string;
  slug: string;
  category_id: string;
  name: string;
  notes: string | null;
  sort_order: number;
  usage_count: number;
  editable: boolean;
  layer: "global" | "camp" | "personal";
}

export default async function AdminPackingListPage() {
  const { orgId } = await requireAdminContext();
  await requireEventFeature("Packing", "admin");
  const year = await getActiveCampYear(orgId);

  const [categoriesData, resolved, usageMap] = await Promise.all([
    dbAdmin
      .select({
        id: packingListCategories.id,
        name: packingListCategories.name,
        sort_order: packingListCategories.sortOrder,
      })
      .from(packingListCategories)
      .where(eq(packingListCategories.orgId, orgId))
      .orderBy(asc(packingListCategories.sortOrder)),
    getResolvedPackingList({ orgId, year }),
    countPackingStatusBySlug(orgId, year),
  ]);

  const campCategories: Category[] = categoriesData.map((c) => ({
    id: c.id,
    name: c.name,
    sort_order: c.sort_order ?? 0,
    editable: true,
  }));

  const categoryByName = new Map(campCategories.map((c) => [c.name, c]));
  const extraNames = [...new Set(resolved.map((item) => item.category).filter((name) => !categoryByName.has(name)))];
  const categories: Category[] = [
    ...campCategories,
    ...extraNames.map((name) => ({ id: `name:${name}`, name, sort_order: 999, editable: false })),
  ];
  const allByName = new Map(categories.map((c) => [c.name, c]));

  const items: Item[] = resolved.map((item) => {
    const campId = campItemIdFromSlug(item.slug);
    const category = allByName.get(item.category);
    return {
      id: campId ?? item.slug,
      slug: item.slug,
      category_id: category?.id ?? `name:${item.category}`,
      name: item.name,
      notes: item.notes,
      sort_order: item.sortOrder,
      usage_count: usageMap.get(item.slug) ?? 0,
      editable: item.layer === "camp" && campId !== null,
      layer: item.layer,
    };
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Packing List</h1>
        <p className="text-base-content/60">Camp list plus the shared base — members see this same merged view</p>
      </div>

      <PackingListAdmin categories={categories} items={items} />
    </div>
  );
}
