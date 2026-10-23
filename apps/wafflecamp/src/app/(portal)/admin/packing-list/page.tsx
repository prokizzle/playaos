import { redirect } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { getPlayaos } from "@/lib/playaos";
import { getMemberToken } from "@/lib/playaos/token";

import { createCategory, createItem, deleteCategory, deleteItem, updateCategory, updateItem } from "./actions";
import { PackingListAdmin, type PackingListAdminActions } from "./packing-list-admin";

export default async function AdminPackingListPage() {
  const memberToken = await getMemberToken();
  if (!memberToken) {
    redirect("/login");
  }
  const { categories, items } = await getPlayaos(memberToken).packing.getAdminPageData();

  return (
    <div className="space-y-6">
      <PageHeader title="Packing List" subtitle="Manage default packing list items for all members" />

      <PackingListAdmin
        categories={categories}
        items={items}
        actions={
          {
            createCategory,
            updateCategory,
            deleteCategory,
            createItem,
            updateItem,
            deleteItem,
          } satisfies PackingListAdminActions
        }
      />
    </div>
  );
}
