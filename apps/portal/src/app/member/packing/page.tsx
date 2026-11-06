import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { getResolvedPackingList, toPortalPackingList } from "@playa-os/portal-data/queries/packing";
import { Card } from "@playaos/ui-kit";

import { requireEventFeature } from "@/lib/event-features";

import { PackingList } from "./packing-list";

export default async function MemberPackingPage() {
  const { supabaseUserId, orgId } = await requireOrgContext();
  await requireEventFeature("Packing", "member");

  const year = await getActiveCampYear(orgId);
  const resolved = await getResolvedPackingList({ supabaseUserId, orgId, year });
  const { categories, items } = toPortalPackingList(resolved);

  return (
    <div className="container space-y-6 py-6">
      <div>
        <h1 className="font-bold text-2xl">Packing List</h1>
        <p className="text-base-content/60">Track your Burning Man packing progress</p>
      </div>

      <Card>
        <PackingList
          categories={categories.map((c) => ({ id: c.id, name: c.name, sort_order: c.sortOrder }))}
          items={items.map((item) => ({
            id: item.id,
            category_id: item.categoryId,
            name: item.name,
            notes: item.notes,
            memberNotes: item.memberNotes,
            sort_order: item.sortOrder,
            status: item.status,
            isCustom: item.isCustom,
          }))}
        />
      </Card>
    </div>
  );
}
