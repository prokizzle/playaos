import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { budgetItems, budgetSummary, budgetTotals, profiles, vendors } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { getActiveYear, getPlanningYear } from "@playa-os/portal-data/queries/active-year";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { NoActiveYearBanner } from "@playa-os/portal-ui/admin/no-active-year-banner";
import { Button, Card } from "@playaos/ui-kit";
import { and, eq } from "drizzle-orm";

import { requireEventFeature } from "@/lib/event-features";

import { BudgetItemForm } from "./budget-item-form";

const KNOWN_ADMIN_ROLES = new Set(["finance", "operations", "membership", "scholarship"]);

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
  const profile = await dbAdmin.query.profiles.findFirst({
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
  const v = await dbAdmin.query.vendors.findFirst({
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

    await dbAdmin.insert(budgetItems).values({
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
    await dbAdmin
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
    await dbAdmin.delete(budgetItems).where(and(eq(budgetItems.id, itemId), eq(budgetItems.orgId, orgId)));
  } catch (error) {
    logError(error, { action: "deleteBudgetItem" });
  }

  invalidate.adminBudget();
}

export default async function AdminBudgetPage() {
  // Entry-gate the page (§V.V2). Finance is the operational gate; the inner
  // requireAdminContext below also enforces admin-or-better at the auth layer.
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId } = await requireAdminContext();
  await requireEventFeature("BudgetManagement", "admin");

  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    const planningYear = await getPlanningYear(orgId);
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Budget</h1>
        <NoActiveYearBanner hasPlanningYear={!!planningYear} />
      </div>
    );
  }

  const currentYear = activeYear.year;

  const totalsRows = await dbAdmin
    .select()
    .from(budgetTotals)
    .where(and(eq(budgetTotals.year, currentYear), eq(budgetTotals.orgId, orgId)));
  const totals = totalsRows[0] ?? null;

  const summary = await dbAdmin
    .select()
    .from(budgetSummary)
    .where(and(eq(budgetSummary.year, currentYear), eq(budgetSummary.orgId, orgId)))
    .orderBy(budgetSummary.category);

  const itemsRaw = await dbAdmin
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

  const vendorList = await dbAdmin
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

      <Card title="Budget by Category" noPadding>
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
      </Card>

      <BudgetItemForm
        categories={BUDGET_CATEGORIES}
        categoryLabels={categoryLabels}
        vendors={vendorList}
        createAction={createBudgetItem}
      />

      <Card title="Line Items" noPadding>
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
                      <Button variant="ghost" size="xs" type="submit">
                        Save
                      </Button>
                    </form>
                  </td>
                  <td>
                    <form action={deleteBudgetItem}>
                      <input type="hidden" name="itemId" value={item.id} />
                      <Button variant="ghost" size="xs" className="text-error" type="submit">
                        Delete
                      </Button>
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
      </Card>
    </div>
  );
}
