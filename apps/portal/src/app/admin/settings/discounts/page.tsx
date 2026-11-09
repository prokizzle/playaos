import { notFound, redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { discountCodes } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { resolveEventScope } from "@playa-os/portal-data/org/event-scope";
import { Button, Card } from "@playaos/ui-kit";
import { and, desc, eq } from "drizzle-orm";

import { EventRequiredNotice } from "@/components/event-required-notice";
import { financeScopeActor } from "@/lib/finance-event-scope";
import { eventScopeToken, getRequestEventScope, type RequestEventScope } from "@/lib/request-event-scope";

import { createDiscountCode, toggleDiscountCode } from "./actions";

function DiscountsHeader() {
  return <h1 className="font-bold text-2xl">Discount Codes</h1>;
}

/** A scope the page cannot render a form for: choose an event, set a year, or 404. */
function UnrenderableScope({ scope }: { scope: Exclude<RequestEventScope, { kind: "event" | "annual" }> }) {
  if (scope.kind === "event_not_found") notFound();
  if (scope.kind === "event_required") {
    return (
      <div className="space-y-6">
        <DiscountsHeader />
        <EventRequiredNotice year={scope.year} candidates={scope.candidates} action="/admin/settings/discounts" />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <DiscountsHeader />
      <Card>
        <p className="text-base-content/60">
          {scope.reason === "undated_event"
            ? "This event has no dates or camp year — set its dates to manage discount codes."
            : "No active camp year — set one in Bookkeeping to manage discount codes."}
        </p>
      </Card>
    </div>
  );
}

export default async function AdminDiscountsPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId, profileId, role } = await requireOrgContext();
  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // Finance delegates (role "member" + adminRoles ["finance"]) passed the gate above.
  const scope = await getRequestEventScope(financeScopeActor({ orgId, profileId, role }, hasFinance), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") return <UnrenderableScope scope={scope} />;

  // Discount codes have no event_id (ADR-129): they stay year-scoped to the scope's year.
  const { year } = scope;
  const scopeToken = eventScopeToken(scope);

  // Several events share this year, so their codes are shared too until playa-0i3qp.11.11 adds event_id.
  const sharedYearEvent =
    scope.kind === "event" && (await resolveEventScope({ orgId, year })).status === "event_required"
      ? scope.event.name
      : null;

  const codes = await dbAdmin
    .select()
    .from(discountCodes)
    .where(and(eq(discountCodes.year, year), eq(discountCodes.orgId, orgId)))
    .orderBy(desc(discountCodes.createdAt));

  return (
    <div key={scopeToken} className="space-y-6">
      <DiscountsHeader />
      <p className="text-base-content/60">
        {scope.kind === "event" ? `Codes for ${scope.event.name} (${year})` : `Codes for ${year}`}
      </p>
      {sharedYearEvent && (
        <div role="note" className="alert alert-info">
          Discount codes are year-wide: these codes apply to every event in {year}, not only {sharedYearEvent}.
        </div>
      )}

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Create New Code</h2>
          {/* Keyed by scope: a draft typed under one event remounts empty when the scope changes. */}
          <form
            key={scopeToken}
            action={async (fd: FormData) => {
              "use server";
              await createDiscountCode(fd);
            }}
            className="grid gap-4 md:grid-cols-4"
          >
            <input type="hidden" name="scope" value={scopeToken} />
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="code">
                Code
              </label>
              <input
                id="code"
                name="code"
                placeholder="EARLYBIRD"
                required
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="discount_type">
                Type
              </label>
              <select
                id="discount_type"
                name="discount_type"
                defaultValue="fixed"
                className="select select-bordered w-full bg-base-200"
              >
                <option value="fixed">Fixed Amount</option>
                <option value="percent">Percentage</option>
                <option value="set_price">Set Price</option>
              </select>
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="discount_value">
                Value
              </label>
              <input
                id="discount_value"
                name="discount_value"
                type="number"
                step="0.01"
                required
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="max_uses">
                Max Uses
              </label>
              <input
                id="max_uses"
                name="max_uses"
                type="number"
                placeholder="Unlimited"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset md:col-span-3">
              <label className="fieldset-legend" htmlFor="description">
                Description
              </label>
              <input
                id="description"
                name="description"
                placeholder="Build week volunteer discount"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
            <div className="flex items-end">
              <Button variant="primary" type="submit">
                Create
              </Button>
            </div>
          </form>
        </div>
      </div>

      <Card title="Active Codes" noPadding>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Description</th>
                <th>Discount</th>
                <th>Usage</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {codes.map((code) => (
                <tr key={code.id}>
                  <td className="font-bold font-mono">{code.code}</td>
                  <td>{code.description || "-"}</td>
                  <td>
                    {code.discountType === "fixed" && `$${code.discountValue} off`}
                    {code.discountType === "percent" && `${code.discountValue}% off`}
                    {code.discountType === "set_price" && `$${code.discountValue} flat`}
                  </td>
                  <td>
                    {code.currentUses}/{code.maxUses || "∞"}
                  </td>
                  <td>
                    <span className={`badge badge-sm ${code.isActive ? "badge-success" : "badge-ghost"}`}>
                      {code.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td>
                    <form
                      action={async () => {
                        "use server";
                        await toggleDiscountCode(code.id, !code.isActive, scopeToken);
                      }}
                    >
                      <Button variant="outline" size="sm" type="submit">
                        {code.isActive ? "Deactivate" : "Activate"}
                      </Button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
