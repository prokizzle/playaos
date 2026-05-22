import { redirect } from "next/navigation";

import { and, eq } from "drizzle-orm";

import { NoActiveYearBanner } from "@/app/(app)/(portal)/admin/bookkeeping/components/no-active-year-banner";
import { SectionCard } from "@/components/ui/section-card";
import { requireAdminContext } from "@/lib/auth/clerk";
import { hasAdminRole } from "@/lib/auth/roles";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { budgetItems, budgetSummary, budgetTotals, profiles, vendors } from "@/lib/drizzle/schema/schema";
import { ForbiddenError } from "@/lib/errors/errors";
import { logError } from "@/lib/errors/logger";
import { getActiveYear, getPlanningYear } from "@/lib/queries/active-year";

const KNOWN_ADMIN_ROLES = new Set(["finance", "operations", "membership", "scholarship"]);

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

async function requireFinanceAdminContext() {
  // Resolve auth + role in a single profile lookup. The earlier version
  // called `hasAdminRole("finance")` which re-ran `requireOrgContext()` +
  // a second profile query on every action invocation — wasteful and a
  // measurable hit on the budget mutation paths.
  const ctx = await requireAdminContext();
  const profile = await db.query.profiles.findFirst({
    where: eq(profiles.id, ctx.profileId),
    columns: { role: true, adminRoles: true, isDeveloper: true },
  });
  if (profile?.role === "super_admin" || profile?.isDeveloper === true) return ctx;

  const adminRoles = ((profile?.adminRoles as string[] | null) ?? [])
    .map((r) => r.trim())
    .filter((r) => KNOWN_ADMIN_ROLES.has(r));
  const hasFinance = adminRoles.length === 0 ? profile?.role === "admin" : adminRoles.includes("finance");

  if (!hasFinance) throw new ForbiddenError("Finance role required");
  return ctx;
}

/** Returns vendorId only when it belongs to the caller's org + year; else null. */
async function resolveVendorId(rawId: string, orgId: string, year: number): Promise<string | null> {
  if (!rawId) return null;
  const v = await db.query.vendors.findFirst({
    where: and(eq(vendors.id, rawId), eq(vendors.orgId, orgId), eq(vendors.year, year)),
    columns: { id: true },
  });
  return v?.id ?? null;
}

async function createBudgetItem(formData: FormData) {
  "use server";
  const { orgId } = await requireFinanceAdminContext();
  const activeYear = await getActiveYear(orgId);
  if (!activeYear) return; // Page gates access; this is a safety check
  const year = activeYear.year;

  try {
    // Validate vendorId belongs to this org + year. `budget_items.vendor_id`
    // only FKs `vendors.id`, so without scope-checking a crafted request
    // could create cross-org references.
    const vendorId = await resolveVendorId((formData.get("vendorId") as string) ?? "", orgId, year);

    await db.insert(budgetItems).values({
      category: formData.get("category") as BudgetCategory,
      description: formData.get("description") as string,
      estimatedAmount: Number.parseFloat(formData.get("estimatedAmount") as string).toString(),
      actualAmount: formData.get("actualAmount")
        ? Number.parseFloat(formData.get("actualAmount") as string).toString()
        : null,
      vendorId,
      notes: (formData.get("notes") as string) || null,
      year,
      orgId,
    });
  } catch (error) {
    logError(error, { action: "createBudgetItem" });
  }

  invalidate.adminBudget();
}

async function updateBudgetItem(formData: FormData) {
  "use server";
  const { orgId } = await requireFinanceAdminContext();
  const itemId = formData.get("itemId") as string;

  try {
    await db
      .update(budgetItems)
      .set({
        actualAmount: formData.get("actualAmount")
          ? Number.parseFloat(formData.get("actualAmount") as string).toString()
          : null,
      })
      .where(and(eq(budgetItems.id, itemId), eq(budgetItems.orgId, orgId)));
  } catch (error) {
    logError(error, { action: "updateBudgetItem" });
  }

  invalidate.adminBudget();
}

async function deleteBudgetItem(formData: FormData) {
  "use server";
  const { orgId } = await requireFinanceAdminContext();
  const itemId = formData.get("itemId") as string;

  try {
    await db.delete(budgetItems).where(and(eq(budgetItems.id, itemId), eq(budgetItems.orgId, orgId)));
  } catch (error) {
    logError(error, { action: "deleteBudgetItem" });
  }

  invalidate.adminBudget();
}

export default async function AdminBudgetPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId } = await requireAdminContext();

  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    const planningYear = await getPlanningYear(orgId);
    return (
      <div className="container space-y-6 py-6">
        <h1 className="font-bold text-2xl">Budget</h1>
        <NoActiveYearBanner hasPlanningYear={!!planningYear} />
      </div>
    );
  }

  const currentYear = activeYear.year;

  // Get budget totals
  const totalsRows = await db
    .select()
    .from(budgetTotals)
    .where(and(eq(budgetTotals.year, currentYear), eq(budgetTotals.orgId, orgId)));
  const totals = totalsRows[0] ?? null;

  // Get budget summary by category
  const summary = await db
    .select()
    .from(budgetSummary)
    .where(and(eq(budgetSummary.year, currentYear), eq(budgetSummary.orgId, orgId)))
    .orderBy(budgetSummary.category);

  // Get all budget items with vendor info
  const itemsRaw = await db
    .select({
      id: budgetItems.id,
      category: budgetItems.category,
      description: budgetItems.description,
      estimatedAmount: budgetItems.estimatedAmount,
      actualAmount: budgetItems.actualAmount,
      vendorId: budgetItems.vendorId,
      notes: budgetItems.notes,
      year: budgetItems.year,
      orgId: budgetItems.orgId,
      vendorName: vendors.name,
    })
    .from(budgetItems)
    .leftJoin(vendors, and(eq(budgetItems.vendorId, vendors.id), eq(vendors.orgId, orgId)))
    .where(and(eq(budgetItems.year, currentYear), eq(budgetItems.orgId, orgId)))
    .orderBy(budgetItems.category, budgetItems.description);

  const items = itemsRaw.map((row) => ({
    ...row,
    vendor: row.vendorId ? { id: row.vendorId, name: row.vendorName } : null,
  }));

  // Get vendors for linking
  const vendorList = await db
    .select({ id: vendors.id, name: vendors.name })
    .from(vendors)
    .where(and(eq(vendors.year, currentYear), eq(vendors.orgId, orgId)))
    .orderBy(vendors.name);

  const totalBudget = Number(totals?.totalBudget ?? 0);
  const totalSpent = Number(totals?.totalSpent ?? 0);
  const remaining = Number(totals?.remaining ?? 0);
  const percentUsed = totalBudget > 0 ? Math.round((totalSpent / totalBudget) * 100) : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Budget Dashboard</h1>
        <p className="text-base-content/60">Track camp budget for {currentYear}</p>
      </div>

      {/* Budget Overview */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <div className="card col-span-1 border border-base-300 bg-base-100 shadow-sm md:col-span-2">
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
      <SectionCard title="Budget by Category" noPadding>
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
              {summary.map((cat) => {
                const variance = Number(cat.totalEstimated ?? 0) - Number(cat.totalActual ?? 0);
                return (
                  <tr key={cat.category}>
                    <td>{categoryLabels[cat.category as BudgetCategory]}</td>
                    <td className="text-right font-mono">${Number(cat.totalEstimated ?? 0).toLocaleString()}</td>
                    <td className="text-right font-mono">${Number(cat.totalActual ?? 0).toLocaleString()}</td>
                    <td className={`text-right font-mono ${variance >= 0 ? "text-success" : "text-error"}`}>
                      {variance >= 0 ? "+" : ""}
                      {variance.toLocaleString()}
                    </td>
                  </tr>
                );
              })}
              {summary.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-4 text-center text-base-content/60">
                    No budget items yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {/* Add Budget Item */}
      <BudgetItemForm
        categories={BUDGET_CATEGORIES}
        categoryLabels={categoryLabels}
        vendors={vendorList}
        createAction={createBudgetItem}
      />

      {/* Budget Line Items */}
      <SectionCard title="Line Items" noPadding>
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
              {items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <span className="badge badge-outline">{categoryLabels[item.category as BudgetCategory]}</span>
                  </td>
                  <td>{item.description}</td>
                  <td className="text-base-content/60 text-sm">{item.vendor?.name || "-"}</td>
                  <td className="text-right font-mono">${Number(item.estimatedAmount).toLocaleString()}</td>
                  <td className="text-right">
                    <form action={updateBudgetItem} className="inline-flex items-center gap-1">
                      <input type="hidden" name="itemId" value={item.id} />
                      <span className="font-mono">$</span>
                      <input
                        type="number"
                        name="actualAmount"
                        defaultValue={item.actualAmount ?? ""}
                        placeholder="0"
                        className="input input-bordered input-xs w-20 bg-base-200 font-mono"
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
              {items.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-base-content/60">
                    No budget items yet. Add items above to track your camp budget.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}
