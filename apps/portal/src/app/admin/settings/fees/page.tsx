import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { addOns, commitments, feeTiers } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { tierEligibilityRules as tierEligibilityRulesSchema } from "@playa-os/portal-data/contracts/tier-eligibility-rule";
import { Button } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";

import {
  createFeeTier,
  createRvFeeTier,
  deleteFeeTier,
  setFeeTierActive,
  updateFeeTier,
  updateTierEligibilityRules,
} from "./actions";
import { RuleBuilder } from "./rule-builder";
export default async function AdminFeesPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  // Load ALL commitments + add-ons (incl. inactive) so existing rules
  // referencing deactivated defs still render with their displayName instead
  // of falling back to a raw UUID. The rule builder filters the "Add rule"
  // picker to active-only on the client side.
  const [feeTierRows, commitmentRows, addOnRows] = await Promise.all([
    dbAdmin
      .select()
      .from(feeTiers)
      .where(and(eq(feeTiers.year, year), eq(feeTiers.orgId, orgId)))
      .orderBy(asc(feeTiers.amount)),
    dbAdmin
      .select({
        id: commitments.id,
        name: commitments.name,
        displayName: commitments.displayName,
        dataType: commitments.dataType,
        isActive: commitments.isActive,
      })
      .from(commitments)
      .where(and(eq(commitments.orgId, orgId), eq(commitments.year, year)))
      .orderBy(asc(commitments.displayName)),
    dbAdmin
      .select({
        id: addOns.id,
        name: addOns.name,
        displayName: addOns.displayName,
        isActive: addOns.isActive,
        countsForTierEligibility: addOns.countsForTierEligibility,
      })
      .from(addOns)
      .where(and(eq(addOns.orgId, orgId), eq(addOns.year, year)))
      .orderBy(asc(addOns.displayName)),
  ]);

  const duesTiers = feeTierRows.filter((t) => !t.name.startsWith("rv_"));
  const rvTiers = feeTierRows.filter((t) => t.name.startsWith("rv_"));
  const commitmentDefs = commitmentRows.map((c) => ({
    id: c.id,
    name: c.name,
    displayName: c.displayName,
    dataType: c.dataType as "integer" | "boolean",
    isActive: c.isActive,
  }));
  const showRuleBuilder = duesTiers.length >= 2;

  return (
    <div className="space-y-6">
      <h1 className="font-bold text-2xl">Dues Tiers</h1>
      <p className="text-base-content/60">
        Configure membership dues tiers for {year}. One or more tiers; names and amounts are configurable. Changes
        affect pay-dues and new signups.
      </p>

      {duesTiers.length === 0 && (
        <div className="rounded-lg border border-base-300 bg-base-100 p-6 text-center text-base-content/70">
          No dues tiers yet — add your first below.
        </div>
      )}

      {duesTiers.length > 0 && duesTiers.length < 2 && (
        <div className="rounded-lg border border-base-300 bg-base-100 p-3 text-base-content/70 text-sm">
          Eligibility rules apply when a camp has 2+ tiers.
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {duesTiers.map((tier) => (
          <div
            key={tier.id}
            className={`card shadow ${tier.isActive ? "bg-base-100" : "border border-base-300 border-dashed bg-base-200"}`}
          >
            <div className="card-body">
              <div className="flex items-start justify-between gap-2">
                <h2 className="card-title">{tier.displayName}</h2>
                {!tier.isActive && <span className="badge badge-ghost badge-sm">Inactive</span>}
              </div>
              <p className="text-base-content/60 text-sm">Slug: {tier.name}</p>
              <form
                action={async (fd: FormData) => {
                  "use server";
                  await updateFeeTier.bind(null, tier.id)(fd);
                }}
                className="space-y-4"
              >
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor={`display_name_${tier.id}`}>
                    Display Name
                  </label>
                  <input
                    id={`display_name_${tier.id}`}
                    name="display_name"
                    defaultValue={tier.displayName}
                    className="input input-bordered w-full bg-base-200"
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor={`amount_${tier.id}`}>
                    Amount ($)
                  </label>
                  <input
                    id={`amount_${tier.id}`}
                    name="amount"
                    type="number"
                    step="0.01"
                    defaultValue={tier.amount}
                    className="input input-bordered w-full bg-base-200"
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor={`guideline_${tier.id}`}>
                    Guideline (optional)
                  </label>
                  <input
                    id={`guideline_${tier.id}`}
                    name="guideline"
                    defaultValue={tier.guideline ?? ""}
                    placeholder="e.g. If you fly economy"
                    className="input input-bordered w-full bg-base-200"
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor={`description_${tier.id}`}>
                    Description (optional)
                  </label>
                  <textarea
                    id={`description_${tier.id}`}
                    name="description"
                    defaultValue={tier.description ?? ""}
                    rows={2}
                    className="textarea textarea-bordered w-full bg-base-200"
                  />
                </fieldset>
                <Button variant="primary" size="sm" type="submit">
                  Save
                </Button>
              </form>
              {showRuleBuilder
                ? (() => {
                    // safeParse so a single malformed jsonb blob (manual DB edit,
                    // prior bad data) doesn't 500 the whole settings page. On
                    // failure we drop the stored rules and warn the admin
                    // inline; saving will overwrite the bad data.
                    const parsed = tierEligibilityRulesSchema.safeParse(tier.eligibilityRules ?? []);
                    return (
                      <div className="mt-4 space-y-2">
                        {!parsed.success && (
                          <div className="rounded-md border border-warning bg-warning/10 p-3 text-sm" role="alert">
                            <p className="font-medium">
                              ⚠️ Stored eligibility rules for this tier are malformed and were ignored. Saving will
                              replace them.
                            </p>
                            <details className="mt-1">
                              <summary className="cursor-pointer text-xs opacity-80">Show error details</summary>
                              <pre className="mt-1 whitespace-pre-wrap text-xs">{parsed.error.message}</pre>
                            </details>
                          </div>
                        )}
                        <RuleBuilder
                          tierId={tier.id}
                          initialRules={parsed.success ? parsed.data : []}
                          commitments={commitmentDefs}
                          addOns={addOnRows}
                          saveAction={async (rulesJson: string) => {
                            "use server";
                            return updateTierEligibilityRules(tier.id, rulesJson);
                          }}
                        />
                      </div>
                    );
                  })()
                : null}
              <div className="mt-4 flex items-center gap-2 border-base-300 border-t pt-3">
                <form
                  action={async () => {
                    "use server";
                    await setFeeTierActive(tier.id, !tier.isActive);
                  }}
                >
                  <Button variant="ghost" size="sm" type="submit">
                    {tier.isActive ? "Deactivate" : "Activate"}
                  </Button>
                </form>
                <form
                  action={async () => {
                    "use server";
                    await deleteFeeTier(tier.id);
                  }}
                >
                  <Button variant="error" size="sm" type="submit" aria-label={`Delete ${tier.displayName}`}>
                    Delete
                  </Button>
                </form>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Add tier</h2>
          <form
            action={async (fd: FormData) => {
              "use server";
              await createFeeTier(fd);
            }}
            className="space-y-4"
          >
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_tier_name">
                Slug (lowercase, no spaces)
              </label>
              <input
                id="new_tier_name"
                name="name"
                placeholder="e.g. champion"
                className="input input-bordered w-full bg-base-200"
                required
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_tier_display_name">
                Display Name
              </label>
              <input
                id="new_tier_display_name"
                name="display_name"
                placeholder="e.g. Champion"
                className="input input-bordered w-full bg-base-200"
                required
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_tier_amount">
                Amount ($)
              </label>
              <input
                id="new_tier_amount"
                name="amount"
                type="number"
                step="0.01"
                min="0"
                className="input input-bordered w-full bg-base-200"
                required
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_tier_guideline">
                Guideline (optional)
              </label>
              <input
                id="new_tier_guideline"
                name="guideline"
                placeholder="e.g. If you fly first class"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_tier_description">
                Description (optional)
              </label>
              <textarea
                id="new_tier_description"
                name="description"
                rows={2}
                className="textarea textarea-bordered w-full bg-base-200"
              />
            </fieldset>
            <Button variant="primary" size="sm" type="submit">
              Add tier
            </Button>
          </form>
        </div>
      </div>

      <div className="divider" />

      <h2 className="font-bold text-2xl">RV Dues</h2>
      <p className="text-base-content/60">
        Configure RV hookup fees for {year}. Each tier corresponds to an amperage type (e.g. 30-amp, 50-amp).
      </p>

      {rvTiers.length === 0 && (
        <div className="rounded-lg border border-base-300 bg-base-100 p-6 text-center text-base-content/70">
          No RV tiers yet — add one below.
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {rvTiers.map((tier) => (
          <div
            key={tier.id}
            className={`card shadow ${tier.isActive ? "bg-base-100" : "border border-base-300 border-dashed bg-base-200"}`}
          >
            <div className="card-body">
              <div className="flex items-start justify-between gap-2">
                <h2 className="card-title">{tier.displayName}</h2>
                {!tier.isActive && <span className="badge badge-ghost badge-sm">Inactive</span>}
              </div>
              <p className="text-base-content/60 text-sm">Slug: {tier.name}</p>
              <form
                action={async (fd: FormData) => {
                  "use server";
                  await updateFeeTier.bind(null, tier.id)(fd);
                }}
                className="space-y-4"
              >
                {/* Preserve existing guideline/description — updateFeeTier writes all four fields */}
                <input type="hidden" name="guideline" value={tier.guideline ?? ""} />
                <input type="hidden" name="description" value={tier.description ?? ""} />
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor={`rv_display_name_${tier.id}`}>
                    Display Name
                  </label>
                  <input
                    id={`rv_display_name_${tier.id}`}
                    name="display_name"
                    defaultValue={tier.displayName}
                    className="input input-bordered w-full bg-base-200"
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor={`rv_amount_${tier.id}`}>
                    Amount ($)
                  </label>
                  <input
                    id={`rv_amount_${tier.id}`}
                    name="amount"
                    type="number"
                    step="0.01"
                    min="0"
                    defaultValue={tier.amount}
                    className="input input-bordered w-full bg-base-200"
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
                    await setFeeTierActive(tier.id, !tier.isActive);
                  }}
                >
                  <Button variant="ghost" size="sm" type="submit">
                    {tier.isActive ? "Deactivate" : "Activate"}
                  </Button>
                </form>
                <form
                  action={async () => {
                    "use server";
                    await deleteFeeTier(tier.id);
                  }}
                >
                  <Button variant="error" size="sm" type="submit" aria-label={`Delete ${tier.displayName}`}>
                    Delete
                  </Button>
                </form>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Add RV tier</h2>
          <form
            action={async (fd: FormData) => {
              "use server";
              await createRvFeeTier(fd);
            }}
            className="space-y-4"
          >
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_rv_tier_name">
                Amperage type (e.g. 30amp)
              </label>
              <div className="flex items-center gap-2">
                <span className="text-base-content/50 text-sm">rv_</span>
                <input
                  id="new_rv_tier_name"
                  name="name"
                  placeholder="30amp"
                  className="input input-bordered flex-1 bg-base-200"
                  required
                />
              </div>
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_rv_tier_display_name">
                Display Name
              </label>
              <input
                id="new_rv_tier_display_name"
                name="display_name"
                placeholder="e.g. 30-Amp RV Hookup"
                className="input input-bordered w-full bg-base-200"
                required
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_rv_tier_amount">
                Amount ($)
              </label>
              <input
                id="new_rv_tier_amount"
                name="amount"
                type="number"
                step="0.01"
                min="0"
                className="input input-bordered w-full bg-base-200"
                required
              />
            </fieldset>
            <Button variant="primary" size="sm" type="submit">
              Add RV tier
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
