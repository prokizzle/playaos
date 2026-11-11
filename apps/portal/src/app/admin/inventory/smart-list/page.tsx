import { dbAdmin } from "@playa-os/db/client";
import { inventoryShoppingList } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { Card } from "@playaos/ui-kit";
import { eq } from "drizzle-orm";
import { ShoppingCart, Sparkles } from "lucide-react";
import type { Metadata } from "next";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { getRequestEventScope } from "@/lib/request-event-scope";

import { loadBudgetRemaining } from "./budget-remaining";

export const metadata: Metadata = {
  title: "Smart Shopping List | Admin",
  description: "AI-generated shopping list organized by vendor",
};

export default async function SmartShoppingListPage() {
  const { orgId, profileId, role } = await requireAdminContext();
  // requireAdminContext() admitted the caller, delegates included: that is the gate result.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  // The scope may be the active year's single event, not only an explicit selection: gate on the
  // event this page reads, or the org's own features on the annual path (#2443 review).
  await requireEventFeatureInScope("InventoryManagement", orgId, scope.kind === "event" ? scope.event.id : null);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <AdminScopeUnavailable scope={scope} action="/admin/inventory/smart-list" feature="the smart shopping list" />
    );
  }

  // Get shopping list items (scoped to this org)
  const shoppingItems = await dbAdmin
    .select()
    .from(inventoryShoppingList)
    .where(eq(inventoryShoppingList.orgId, orgId));

  const budgetRemaining = await loadBudgetRemaining(orgId, scope);
  const totalEstimatedCost = shoppingItems.reduce((sum, item) => sum + Number(item.estimatedCost ?? 0), 0);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <ShoppingCart className="h-6 w-6" />
          Smart Shopping List
          <Sparkles className="h-5 w-5 text-warning" />
        </h1>
        <p className="mt-1 text-base-content/60">AI-generated shopping list grouped by vendor and priority</p>
      </div>

      {/* Budget Overview */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{shoppingItems.length}</div>
            <div className="text-base-content/60 text-sm">Items to Buy</div>
          </div>
        </div>
        <div className="card border border-warning/30 bg-warning/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-warning">${totalEstimatedCost.toLocaleString()}</div>
            <div className="text-base-content/60 text-sm">Estimated Total</div>
          </div>
        </div>
        <div
          className={`card border ${
            budgetRemaining >= totalEstimatedCost ? "border-success/30 bg-success/10" : "border-error/30 bg-error/10"
          }`}
        >
          <div className="card-body p-4">
            <div
              className={`font-bold text-2xl ${budgetRemaining >= totalEstimatedCost ? "text-success" : "text-error"}`}
            >
              ${budgetRemaining.toLocaleString()}
            </div>
            <div className="text-base-content/60 text-sm">Budget Remaining</div>
          </div>
        </div>
      </div>

      {/* Shopping List Generator */}
      <Card title="Generate Smart List">
        <p className="text-base-content/60 text-sm">
          Let AI organize your shopping list by vendor, priority, and budget constraints
        </p>
        {
          await (async () => {
            const { ShoppingListGenerator } = await import("./shopping-list-generator");
            return (
              <ShoppingListGenerator
                items={shoppingItems
                  .filter((item): item is typeof item & { name: string; category: string } =>
                    Boolean(item.name && item.category),
                  )
                  .map((item) => ({
                    name: item.name,
                    category: item.category,
                    quantity_needed: item.quantityNeeded ?? 0,
                    quantity_on_hand: item.quantityOnHand ?? 0,
                    unit_cost: item.unitCost != null ? Number(item.unitCost) : null,
                    purchase_url: item.purchaseUrl,
                  }))}
                budgetRemaining={budgetRemaining}
              />
            );
          })()
        }
      </Card>

      {/* Current Shopping Items */}
      <Card title="Items Needed" noPadding>
        <div className="px-6 pt-2 pb-2">
          <p className="text-base-content/60 text-sm">Raw shopping list from inventory needs</p>
        </div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Category</th>
                <th className="text-right">Have</th>
                <th className="text-right">Need</th>
                <th className="text-right">To Buy</th>
                <th className="text-right">Est. Cost</th>
              </tr>
            </thead>
            <tbody>
              {shoppingItems.map((item) => (
                <tr key={item.id}>
                  <td className="font-medium">{item.name}</td>
                  <td>
                    <span className="badge badge-outline">{item.category}</span>
                  </td>
                  <td className="text-right font-mono">{item.quantityOnHand}</td>
                  <td className="text-right font-mono">{item.quantityNeeded}</td>
                  <td className="text-right font-bold font-mono text-warning">{item.quantityToBuy}</td>
                  <td className="text-right font-mono">${Number(item.estimatedCost ?? 0).toLocaleString()}</td>
                </tr>
              ))}
              {shoppingItems.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-base-content/60">
                    No items need purchasing
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
