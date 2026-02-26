import { redirect } from "next/navigation";

import { hasAdminRole } from "@/lib/auth/roles";
import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

import { BudgetItemForm } from "./budget-item-form";

const BUDGET_CATEGORIES = [
  "infrastructure",
  "kitchen",
  "entertainment",
  "sanitation",
  "power",
  "water",
  "supplies",
  "transportation",
  "contingency",
  "other",
] as const;

type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];

const categoryLabels: Record<BudgetCategory, string> = {
  infrastructure: "Infrastructure",
  kitchen: "Kitchen",
  entertainment: "Entertainment",
  sanitation: "Sanitation",
  power: "Power/Electric",
  water: "Water",
  supplies: "Supplies",
  transportation: "Transportation",
  contingency: "Contingency",
  other: "Other",
};

async function createBudgetItem(formData: FormData) {
  "use server";
  const supabase = await createServiceClient();
  const year = new Date().getFullYear();

  const { error } = await supabase.from("budget_items").insert({
    category: formData.get("category") as BudgetCategory,
    description: formData.get("description") as string,
    estimated_amount: parseFloat(formData.get("estimatedAmount") as string),
    actual_amount: formData.get("actualAmount") ? parseFloat(formData.get("actualAmount") as string) : null,
    vendor_id: (formData.get("vendorId") as string) || null,
    notes: (formData.get("notes") as string) || null,
    year,
  });

  if (error) logError(error, { action: "createBudgetItem" });
  invalidate.adminBudget();
}

async function updateBudgetItem(formData: FormData) {
  "use server";
  const supabase = await createServiceClient();
  const itemId = formData.get("itemId") as string;

  const { error } = await supabase
    .from("budget_items")
    .update({
      actual_amount: formData.get("actualAmount") ? parseFloat(formData.get("actualAmount") as string) : null,
    })
    .eq("id", itemId);

  if (error) logError(error, { action: "updateBudgetItem" });
  invalidate.adminBudget();
}

async function deleteBudgetItem(formData: FormData) {
  "use server";
  const supabase = await createServiceClient();
  const itemId = formData.get("itemId") as string;

  const { error } = await supabase.from("budget_items").delete().eq("id", itemId);
  if (error) logError(error, { action: "deleteBudgetItem" });
  invalidate.adminBudget();
}

export default async function AdminBudgetPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const supabase = await createServiceClient();
  const currentYear = new Date().getFullYear();

  // Get budget totals
  const { data: totals } = await supabase.from("budget_totals").select("*").eq("year", currentYear).single();

  // Get budget summary by category
  const { data: summary } = await supabase.from("budget_summary").select("*").eq("year", currentYear).order("category");

  // Get all budget items
  const { data: items } = await supabase
    .from("budget_items")
    .select(`
      id,
      category,
      description,
      estimated_amount,
      actual_amount,
      notes,
      vendor:vendors!vendor_id(id, name)
    `)
    .eq("year", currentYear)
    .order("category")
    .order("description");

  // Get vendors for linking
  const { data: vendors } = await supabase.from("vendors").select("id, name").eq("year", currentYear).order("name");

  const totalBudget = totals?.total_budget ?? 0;
  const totalSpent = totals?.total_spent ?? 0;
  const remaining = totals?.remaining ?? 0;
  const percentUsed = totalBudget > 0 ? Math.round((totalSpent / totalBudget) * 100) : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Budget Dashboard</h1>
        <p className="text-base-content/60">Track camp budget for {currentYear}</p>
      </div>

      {/* Budget Overview */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <div className="card col-span-1 border bg-base-100 md:col-span-2">
          <div className="card-body p-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-bold text-3xl">${totalBudget.toLocaleString()}</div>
                <div className="text-base-content/60 text-sm">Total Budget</div>
              </div>
              <div
                className="radial-progress text-primary"
                style={{ "--value": percentUsed, "--size": "4rem" } as React.CSSProperties}
              >
                {percentUsed}%
              </div>
            </div>
          </div>
        </div>
        <div className="card border border-warning/30 bg-warning/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-warning">${totalSpent.toLocaleString()}</div>
            <div className="text-base-content/60 text-sm">Spent</div>
          </div>
        </div>
        <div
          className={`card border ${remaining >= 0 ? "border-success/30 bg-success/10" : "border-error/30 bg-error/10"}`}
        >
          <div className="card-body p-4">
            <div className={`font-bold text-2xl ${remaining >= 0 ? "text-success" : "text-error"}`}>
              ${Math.abs(remaining).toLocaleString()}
            </div>
            <div className="text-base-content/60 text-sm">{remaining >= 0 ? "Remaining" : "Over Budget"}</div>
          </div>
        </div>
      </div>

      {/* Budget by Category */}
      <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
        <div className="border-base-300 border-b p-6">
          <h2 className="font-semibold text-lg">Budget by Category</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Category</th>
                <th className="text-right">Estimated</th>
                <th className="text-right">Actual</th>
                <th className="text-right">Variance</th>
              </tr>
            </thead>
            <tbody>
              {summary?.map((cat) => {
                const variance = (cat.total_estimated ?? 0) - (cat.total_actual ?? 0);
                return (
                  <tr key={cat.category}>
                    <td>{categoryLabels[cat.category as BudgetCategory]}</td>
                    <td className="text-right font-mono">${(cat.total_estimated ?? 0).toLocaleString()}</td>
                    <td className="text-right font-mono">${(cat.total_actual ?? 0).toLocaleString()}</td>
                    <td className={`text-right font-mono ${variance >= 0 ? "text-success" : "text-error"}`}>
                      {variance >= 0 ? "+" : ""}
                      {variance.toLocaleString()}
                    </td>
                  </tr>
                );
              })}
              {(!summary || summary.length === 0) && (
                <tr>
                  <td colSpan={4} className="py-4 text-center text-base-content/60">
                    No budget items yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Budget Item */}
      <BudgetItemForm
        categories={BUDGET_CATEGORIES}
        categoryLabels={categoryLabels}
        vendors={vendors ?? []}
        createAction={createBudgetItem}
      />

      {/* Budget Line Items */}
      <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
        <div className="border-base-300 border-b p-6">
          <h2 className="font-semibold text-lg">Line Items</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Category</th>
                <th>Description</th>
                <th>Vendor</th>
                <th className="text-right">Estimated</th>
                <th className="text-right">Actual</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items?.map((item) => (
                <tr key={item.id}>
                  <td>
                    <span className="badge badge-outline">{categoryLabels[item.category as BudgetCategory]}</span>
                  </td>
                  <td>{item.description}</td>
                  <td className="text-base-content/60 text-sm">
                    {(item.vendor as { name: string } | null)?.name || "-"}
                  </td>
                  <td className="text-right font-mono">${item.estimated_amount.toLocaleString()}</td>
                  <td className="text-right">
                    <form action={updateBudgetItem} className="inline-flex items-center gap-1">
                      <input type="hidden" name="itemId" value={item.id} />
                      <span className="font-mono">$</span>
                      <input
                        type="number"
                        name="actualAmount"
                        defaultValue={item.actual_amount ?? ""}
                        placeholder="0"
                        className="input input-bordered input-xs w-20 font-mono"
                        step="0.01"
                      />
                      <button type="submit" className="btn btn-xs btn-ghost">
                        Save
                      </button>
                    </form>
                  </td>
                  <td>
                    <form action={deleteBudgetItem}>
                      <input type="hidden" name="itemId" value={item.id} />
                      <button type="submit" className="btn btn-ghost btn-xs text-error">
                        Delete
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
              {(!items || items.length === 0) && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-base-content/60">
                    No budget items yet. Add items above to track your camp budget.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
