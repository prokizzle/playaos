import { ShoppingCart, Sparkles } from "lucide-react";
import type { Metadata } from "next";

import { createClient } from "@/lib/supabase/server";

import { ShoppingListGenerator } from "./shopping-list-generator";

export const metadata: Metadata = {
  title: "Smart Shopping List | Admin",
  description: "AI-generated shopping list organized by vendor",
};

export default async function SmartShoppingListPage() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Get shopping list items
  const { data: shoppingItems } = await supabase.from("inventory_shopping_list").select("*");

  // Get budget totals
  const { data: budgetTotals } = await supabase.from("budget_totals").select("remaining").eq("year", year).single();

  const budgetRemaining = budgetTotals?.remaining ?? 0;
  const totalEstimatedCost = shoppingItems?.reduce((sum, item) => sum + (item.estimated_cost ?? 0), 0) ?? 0;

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
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{shoppingItems?.length ?? 0}</div>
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
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Generate Smart List</h2>
          <p className="text-base-content/60 text-sm">
            Let AI organize your shopping list by vendor, priority, and budget constraints
          </p>
          <ShoppingListGenerator
            items={(shoppingItems ?? [])
              .filter((item): item is typeof item & { name: string; category: string } =>
                Boolean(item.name && item.category),
              )
              .map((item) => ({
                name: item.name,
                category: item.category,
                quantity_needed: item.quantity_needed ?? 0,
                quantity_on_hand: item.quantity_on_hand ?? 0,
                unit_cost: item.unit_cost,
                purchase_url: item.purchase_url,
              }))}
            budgetRemaining={budgetRemaining}
          />
        </div>
      </div>

      {/* Current Shopping Items */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Items Needed</h2>
          <p className="text-base-content/60 text-sm">Raw shopping list from inventory needs</p>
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
                {shoppingItems?.map((item) => (
                  <tr key={item.id}>
                    <td className="font-medium">{item.name}</td>
                    <td>
                      <span className="badge badge-outline">{item.category}</span>
                    </td>
                    <td className="text-right font-mono">{item.quantity_on_hand}</td>
                    <td className="text-right font-mono">{item.quantity_needed}</td>
                    <td className="text-right font-bold font-mono text-warning">{item.quantity_to_buy}</td>
                    <td className="text-right font-mono">${(item.estimated_cost ?? 0).toLocaleString()}</td>
                  </tr>
                ))}
                {(!shoppingItems || shoppingItems.length === 0) && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-base-content/60">
                      No items need purchasing
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
