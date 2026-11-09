import { notFound, redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { getEventBudgetSummary, getEventBudgetTotals } from "@playa-os/db/queries";
import { budgetItems, profiles, vendors } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button, Card } from "@playaos/ui-kit";
import { and, eq, isNull, type SQL } from "drizzle-orm";

import { EventRequiredNotice } from "@/components/event-required-notice";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { financeScopeActor } from "@/lib/finance-event-scope";
import {
  eventScopeToken,
  getRequestEventScope,
  type RenderableEventScope,
  type RequestEventScope,
  resolveRenderedEventScope,
} from "@/lib/request-event-scope";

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

/**
 * Re-authorize the scope the form was rendered for (ADR-132). Never the event cookie and never
 * the clock: another tab may have switched events since this form rendered. Every caller writes, so
 * this keeps the default `access: "write"`: an archived event throws EventReadOnlyError before any write.
 */
async function requireBudgetActionScope(formData: FormData) {
  const { orgId, profileId, role } = await requireFinanceAdminContext();
  // requireFinanceAdminContext already verified finance: delegates scope as organizers here.
  const scope = await resolveRenderedEventScope(
    financeScopeActor({ orgId, profileId, role }, true),
    formData.get("scope"),
    "manage",
  );
  return { orgId, scope };
}

/** Budget items in the scope: the event's own rows, or annual rows of the year that belong to no event. */
function budgetItemsInScope(scope: RenderableEventScope): SQL | undefined {
  return scope.kind === "event"
    ? eq(budgetItems.eventId, scope.event.id)
    : and(eq(budgetItems.year, scope.year), isNull(budgetItems.eventId));
}

function requireItemId(formData: FormData): string {
  const itemId = formData.get("itemId");
  if (typeof itemId !== "string" || itemId.length === 0) throw new ValidationError("Budget item ID is required");
  return itemId;
}

/** Returns vendorId only when it belongs to the caller's org + the scope's roster year; else null. */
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
  const { orgId, scope } = await requireBudgetActionScope(formData);

  try {
    // Validate vendorId belongs to this org + the scope's roster year. `budget_items.vendor_id`
    // only FKs `vendors.id`, so without scope-checking a crafted request
    // could create cross-org references.
    const vendorId = await resolveVendorId((formData.get("vendorId") as string) ?? "", orgId, scope.year);

    await dbAdmin.insert(budgetItems).values({
      category: formData.get("category") as BudgetCategory,
      description: formData.get("description") as string,
      estimatedAmount: Number.parseFloat(formData.get("estimatedAmount") as string).toString(),
      actualAmount: formData.get("actualAmount")
        ? Number.parseFloat(formData.get("actualAmount") as string).toString()
        : null,
      vendorId,
      notes: (formData.get("notes") as string) || null,
      eventId: scope.kind === "event" ? scope.event.id : null,
      year: scope.year,
      orgId,
    });
  } catch (error) {
    logError(error, { action: "createBudgetItem" });
  }

  invalidate.adminBudget();
}

async function updateBudgetItem(formData: FormData) {
  "use server";
  const { orgId, scope } = await requireBudgetActionScope(formData);
  const itemId = requireItemId(formData);

  const rows = await dbAdmin
    .update(budgetItems)
    .set({
      actualAmount: formData.get("actualAmount")
        ? Number.parseFloat(formData.get("actualAmount") as string).toString()
        : null,
    })
    .where(and(eq(budgetItems.id, itemId), eq(budgetItems.orgId, orgId), budgetItemsInScope(scope)))
    .returning({ id: budgetItems.id })
    .catch((error: unknown) => {
      logError(error, { action: "updateBudgetItem" });
      return null;
    });
  if (rows === null) return;
  // Another event's or the annual path's item: this form was not rendered for it.
  if (rows.length === 0) throw new NotFoundError("Budget item", itemId);

  invalidate.adminBudget();
}

async function deleteBudgetItem(formData: FormData) {
  "use server";
  const { orgId, scope } = await requireBudgetActionScope(formData);
  const itemId = requireItemId(formData);

  const rows = await dbAdmin
    .delete(budgetItems)
    .where(and(eq(budgetItems.id, itemId), eq(budgetItems.orgId, orgId), budgetItemsInScope(scope)))
    .returning({ id: budgetItems.id })
    .catch((error: unknown) => {
      logError(error, { action: "deleteBudgetItem" });
      return null;
    });
  if (rows === null) return;
  if (rows.length === 0) throw new NotFoundError("Budget item", itemId);

  invalidate.adminBudget();
}

interface CategoryTotal {
  category: string | null;
  totalEstimated: number;
  totalActual: number;
}

interface BudgetTotals {
  totalBudget: number;
  totalSpent: number;
  remaining: number;
}

const toCents = (value: number) => Math.round(value * 100) / 100;

/**
 * Annual totals from the scoped items. The legacy budget_summary/budget_totals views group by
 * year alone, so they also count event rows that carry a year; the annual path must not.
 */
function summarizeAnnualItems(
  items: { category: string | null; estimatedAmount: string; actualAmount: string | null }[],
) {
  const byCategory = items.reduce<Map<string, CategoryTotal>>((acc, item) => {
    const key = item.category ?? "other";
    const prev = acc.get(key) ?? { category: item.category, totalEstimated: 0, totalActual: 0 };
    return new Map(acc).set(key, {
      ...prev,
      totalEstimated: toCents(prev.totalEstimated + Number(item.estimatedAmount)),
      totalActual: toCents(prev.totalActual + Number(item.actualAmount ?? 0)),
    });
  }, new Map());
  const summary = [...byCategory.values()].sort((a, b) => String(a.category).localeCompare(String(b.category)));
  const totalBudget = toCents(summary.reduce((sum, c) => sum + c.totalEstimated, 0));
  const totalSpent = toCents(summary.reduce((sum, c) => sum + c.totalActual, 0));
  return { summary, totals: { totalBudget, totalSpent, remaining: toCents(totalBudget - totalSpent) } };
}

async function loadEventTotals(orgId: string, eventId: string) {
  const [totals, summary] = await Promise.all([
    getEventBudgetTotals(orgId, eventId),
    getEventBudgetSummary(orgId, eventId),
  ]);
  return {
    totals: {
      totalBudget: Number(totals?.totalBudget ?? 0),
      totalSpent: Number(totals?.totalSpent ?? 0),
      remaining: Number(totals?.remaining ?? 0),
    } satisfies BudgetTotals,
    summary: summary.map((row) => ({
      category: row.category,
      totalEstimated: Number(row.totalEstimated),
      totalActual: Number(row.totalActual),
    })) satisfies CategoryTotal[],
  };
}

async function loadBudget(orgId: string, scope: RenderableEventScope) {
  const [itemsRaw, vendorList] = await Promise.all([
    dbAdmin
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
      .where(and(eq(budgetItems.orgId, orgId), budgetItemsInScope(scope)))
      .orderBy(budgetItems.category, budgetItems.description),
    // vendors has no event_id: the roster is the scope's year (the event's year on the event path).
    dbAdmin
      .select({ id: vendors.id, name: vendors.name })
      .from(vendors)
      .where(and(eq(vendors.year, scope.year), eq(vendors.orgId, orgId)))
      .orderBy(vendors.name),
  ]);

  const items = itemsRaw.map((row) => ({
    ...row,
    vendor: row.vendorId ? { id: row.vendorId, name: row.vendorName } : null,
  }));
  const { totals, summary } =
    scope.kind === "event" ? await loadEventTotals(orgId, scope.event.id) : summarizeAnnualItems(itemsRaw);
  return { items, vendorList, totals, summary };
}

function BudgetHeader({ subtitle }: { subtitle: string }) {
  return (
    <div>
      <h1 className="font-bold text-3xl">Budget Dashboard</h1>
      <p className="text-base-content/60">{subtitle}</p>
    </div>
  );
}

/** A scope the page cannot render a form for: choose an event, set a year, or 404. */
function UnrenderableScope({ scope }: { scope: Exclude<RequestEventScope, { kind: "event" | "annual" }> }) {
  if (scope.kind === "event_not_found") notFound();
  if (scope.kind === "event_required") {
    return (
      <div className="space-y-6">
        <BudgetHeader subtitle="Track camp budget" />
        <EventRequiredNotice year={scope.year} candidates={scope.candidates} action="/admin/budget" />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <BudgetHeader subtitle="Track camp budget" />
      <Card>
        <p className="text-base-content/60">
          {scope.reason === "undated_event"
            ? "This event has no dates or camp year — set its dates to track its budget."
            : "No active camp year — set one in Bookkeeping to track the budget."}
        </p>
      </Card>
    </div>
  );
}

export default async function AdminBudgetPage() {
  // Entry-gate the page (§V.V2). Finance is the operational gate; the inner
  // requireAdminContext below also enforces admin-or-better at the auth layer.
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId, profileId, role } = await requireAdminContext();
  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // Finance delegates (role "member" + adminRoles ["finance"]) passed the gate above.
  const scope = await getRequestEventScope(financeScopeActor({ orgId, profileId, role }, hasFinance), "manage");
  await requireEventFeatureInScope("BudgetManagement", orgId, scope.kind === "event" ? scope.event.id : null);
  if (scope.kind !== "event" && scope.kind !== "annual") return <UnrenderableScope scope={scope} />;

  const scopeToken = eventScopeToken(scope);
  const { items, vendorList, totals, summary } = await loadBudget(orgId, scope);

  const { totalBudget, totalSpent, remaining } = totals;
  const percentUsed = totalBudget > 0 ? Math.round((totalSpent / totalBudget) * 100) : 0;

  return (
    <div key={scopeToken} className="space-y-6">
      <BudgetHeader
        subtitle={
          scope.kind === "event" ? `Track budget for ${scope.event.name}` : `Track camp budget for ${scope.year}`
        }
      />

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
                const variance = cat.totalEstimated - cat.totalActual;
                return (
                  <tr key={cat.category}>
                    <td>{categoryLabels[cat.category as BudgetCategory]}</td>
                    <td className="text-right font-mono">${cat.totalEstimated.toLocaleString()}</td>
                    <td className="text-right font-mono">${cat.totalActual.toLocaleString()}</td>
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
        key={scopeToken}
        categories={BUDGET_CATEGORIES}
        categoryLabels={categoryLabels}
        vendors={vendorList}
        scopeToken={scopeToken}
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
                      <input type="hidden" name="scope" value={scopeToken} />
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
                      <input type="hidden" name="scope" value={scopeToken} />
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
