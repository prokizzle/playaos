import { notFound, redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { addOns } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { definitionScope, effectiveDefinitionsByName } from "@playa-os/portal-data/dues/definition-scope";
import { Button, Card } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";

import { EventRequiredNotice } from "@/components/event-required-notice";
import { financeScopeActor } from "@/lib/finance-event-scope";
import {
  eventScopeToken,
  getRequestEventScope,
  type RenderableEventScope,
  type RequestEventScope,
} from "@/lib/request-event-scope";

import { createAddOn, deleteAddOn, setAddOnActive, updateAddOn } from "./actions";

type PurchaseMethod = "givebutter" | "crowded" | "none";

function externalRefHint(purchaseMethod: PurchaseMethod): string {
  if (purchaseMethod === "givebutter") return "Givebutter campaign ID";
  if (purchaseMethod === "crowded") return "Crowded line item ID";
  return "Not required for 'none'";
}

const PAGE_PATH = "/admin/settings/add-ons";

function AddOnsHeader() {
  return (
    <>
      <h1 className="font-bold text-2xl">Add-ons</h1>
      <p className="text-base-content/60">
        Define purchasable add-ons (RV packages, meal plans, premium upgrades). Some add-ons can gate fee tier
        eligibility — toggle "counts for tier eligibility".
      </p>
    </>
  );
}

/** A scope the page cannot render a form for: choose an event, set a year, or 404. */
function UnrenderableScope({ scope }: { scope: Exclude<RequestEventScope, { kind: "event" | "annual" }> }) {
  if (scope.kind === "event_not_found") notFound();
  if (scope.kind === "event_required") {
    return (
      <div className="space-y-6">
        <AddOnsHeader />
        <EventRequiredNotice year={scope.year} candidates={scope.candidates} action={PAGE_PATH} />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <AddOnsHeader />
      <Card>
        <p className="text-base-content/60">
          {scope.reason === "undated_event"
            ? "This event has no dates or camp year — set its dates to manage add-ons."
            : "No active camp year — set one in Bookkeeping to manage add-ons."}
        </p>
      </Card>
    </div>
  );
}

/**
 * Add-ons for the rendered scope (ADR-129). Event path: the event's own add-ons plus reusable
 * organization add-ons, one effective definition per name. Annual path: that year's add-ons only.
 */
async function loadAddOnRows(orgId: string, scope: RenderableEventScope) {
  const eventId = scope.kind === "event" ? scope.event.id : null;
  const rows = await dbAdmin
    .select()
    .from(addOns)
    .where(and(eq(addOns.orgId, orgId), definitionScope(addOns, { eventId, year: scope.year })))
    .orderBy(asc(addOns.displayName));
  return eventId ? effectiveDefinitionsByName(rows) : rows;
}

export default async function AdminAddOnsPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId, profileId, role } = await requireOrgContext();
  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // Finance delegates (role "member" + adminRoles ["finance"]) passed the gate above.
  const scope = await getRequestEventScope(financeScopeActor({ orgId, profileId, role }, hasFinance), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") return <UnrenderableScope scope={scope} />;

  const scopeToken = eventScopeToken(scope);
  const addOnRows = await loadAddOnRows(orgId, scope);

  return (
    <div key={scopeToken} className="space-y-6">
      <AddOnsHeader />
      {scope.kind === "event" && <p className="text-base-content/60 text-sm">Add-ons for {scope.event.name}</p>}

      {addOnRows.length === 0 && (
        <div className="rounded-lg border border-base-300 bg-base-100 p-6 text-center text-base-content/70">
          No add-ons yet — add your first below.
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {addOnRows.map((addOn) => {
          const purchaseMethod = addOn.purchaseMethod as PurchaseMethod;
          // Reusable organization add-ons are shared by every event: list them, but edit only
          // rows the rendered scope owns (the actions refuse anything else).
          const isReusable = addOn.eventId === null && addOn.year === null;
          return (
            <div
              key={addOn.id}
              className={`card shadow ${addOn.isActive ? "bg-base-100" : "border border-base-300 border-dashed bg-base-200"}`}
            >
              <div className="card-body">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="card-title">{addOn.displayName}</h2>
                  <span className="badge badge-outline badge-sm">{purchaseMethod}</span>
                </div>
                <p className="text-base-content/60 text-sm">Slug: {addOn.name}</p>
                {!addOn.isActive && <span className="badge badge-ghost badge-sm">Inactive</span>}
                {addOn.countsForTierEligibility && (
                  <span className="badge badge-info badge-sm">Counts for tier eligibility</span>
                )}
                {isReusable ? (
                  <p className="text-base-content/60 text-sm">
                    Reusable across events{addOn.amount ? ` — $${addOn.amount}` : ""}. Not editable per event.
                  </p>
                ) : (
                  <>
                    <form
                      action={async (fd: FormData) => {
                        "use server";
                        await updateAddOn.bind(null, addOn.id)(fd);
                      }}
                      className="space-y-4"
                    >
                      <input type="hidden" name="scope" value={scopeToken} />
                      <fieldset className="fieldset">
                        <label className="fieldset-legend" htmlFor={`display_name_${addOn.id}`}>
                          Display Name
                        </label>
                        <input
                          id={`display_name_${addOn.id}`}
                          name="display_name"
                          defaultValue={addOn.displayName}
                          className="input input-bordered w-full bg-base-200"
                        />
                      </fieldset>
                      <fieldset className="fieldset">
                        <label className="fieldset-legend" htmlFor={`amount_${addOn.id}`}>
                          Amount (USD)
                        </label>
                        <input
                          id={`amount_${addOn.id}`}
                          name="amount"
                          type="number"
                          step="0.01"
                          min="0.01"
                          defaultValue={addOn.amount ?? ""}
                          className="input input-bordered w-full bg-base-200"
                        />
                      </fieldset>
                      <fieldset className="fieldset">
                        <label className="fieldset-legend" htmlFor={`purchase_method_${addOn.id}`}>
                          Purchase method
                        </label>
                        <select
                          id={`purchase_method_${addOn.id}`}
                          name="purchase_method"
                          defaultValue={purchaseMethod}
                          className="select select-bordered w-full bg-base-200"
                        >
                          <option value="givebutter">Givebutter</option>
                          <option value="crowded">Crowded</option>
                          <option value="none">None (admin attested only)</option>
                        </select>
                      </fieldset>
                      <fieldset className="fieldset">
                        <label className="fieldset-legend" htmlFor={`external_ref_${addOn.id}`}>
                          External reference
                        </label>
                        <input
                          id={`external_ref_${addOn.id}`}
                          name="external_ref"
                          defaultValue={addOn.externalRef ?? ""}
                          placeholder={externalRefHint(purchaseMethod)}
                          className="input input-bordered w-full bg-base-200"
                        />
                        <p className="text-base-content/60 text-xs">{externalRefHint(purchaseMethod)}</p>
                      </fieldset>
                      <fieldset className="fieldset">
                        <label className="flex items-center gap-2 text-sm" htmlFor={`counts_${addOn.id}`}>
                          <input
                            id={`counts_${addOn.id}`}
                            name="counts_for_tier_eligibility"
                            type="checkbox"
                            defaultChecked={addOn.countsForTierEligibility}
                            className="checkbox checkbox-sm"
                          />
                          Counts for tier eligibility
                        </label>
                      </fieldset>
                      <fieldset className="fieldset">
                        <label className="fieldset-legend" htmlFor={`description_${addOn.id}`}>
                          Description (optional)
                        </label>
                        <textarea
                          id={`description_${addOn.id}`}
                          name="description"
                          defaultValue={addOn.description ?? ""}
                          rows={2}
                          className="textarea textarea-bordered w-full bg-base-200"
                        />
                      </fieldset>
                      <Button variant="primary" size="sm" type="submit">
                        Save
                      </Button>
                    </form>
                    <div className="mt-4 flex items-center gap-2 border-base-300 border-t pt-3">
                      <form
                        action={async () => {
                          "use server";
                          await setAddOnActive(scopeToken, addOn.id, !addOn.isActive);
                        }}
                      >
                        <Button variant="ghost" size="sm" type="submit">
                          {addOn.isActive ? "Deactivate" : "Activate"}
                        </Button>
                      </form>
                      <form
                        action={async () => {
                          "use server";
                          await deleteAddOn(scopeToken, addOn.id);
                        }}
                      >
                        <Button variant="error" size="sm" type="submit" aria-label={`Delete ${addOn.displayName}`}>
                          Delete
                        </Button>
                      </form>
                    </div>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Add add-on</h2>
          {/* Keyed by scope: a draft typed under one event remounts empty when the scope changes. */}
          <form
            key={scopeToken}
            action={async (fd: FormData) => {
              "use server";
              await createAddOn(fd);
            }}
            className="space-y-4"
          >
            <input type="hidden" name="scope" value={scopeToken} />
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_add_on_name">
                Slug (lowercase letters, digits, underscores)
              </label>
              <input
                id="new_add_on_name"
                name="name"
                placeholder="e.g. rv_full_hookup"
                className="input input-bordered w-full bg-base-200"
                required
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_add_on_display_name">
                Display Name
              </label>
              <input
                id="new_add_on_display_name"
                name="display_name"
                placeholder="e.g. RV Full Hookup"
                className="input input-bordered w-full bg-base-200"
                required
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_add_on_amount">
                Amount (USD)
              </label>
              <input
                id="new_add_on_amount"
                name="amount"
                type="number"
                step="0.01"
                min="0.01"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_add_on_purchase_method">
                Purchase method
              </label>
              <select
                id="new_add_on_purchase_method"
                name="purchase_method"
                defaultValue="givebutter"
                className="select select-bordered w-full bg-base-200"
                required
              >
                <option value="givebutter">Givebutter</option>
                <option value="crowded">Crowded</option>
                <option value="none">None (admin attested only)</option>
              </select>
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_add_on_external_ref">
                External reference (required for Givebutter / Crowded)
              </label>
              <input
                id="new_add_on_external_ref"
                name="external_ref"
                placeholder="e.g. Givebutter campaign ID"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="flex items-center gap-2 text-sm" htmlFor="new_add_on_counts">
                <input
                  id="new_add_on_counts"
                  name="counts_for_tier_eligibility"
                  type="checkbox"
                  className="checkbox checkbox-sm"
                />
                Counts for tier eligibility
              </label>
            </fieldset>
            <Button variant="primary" size="sm" type="submit">
              Add add-on
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
