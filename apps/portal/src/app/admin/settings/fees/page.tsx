import { redirect } from "next/navigation";

import { db } from "@playa-os/db/client";
import { feeTiers } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { Button } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";

import { createFeeTier, updateFeeTier } from "./actions";
export default async function AdminFeesPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  const feeTierRows = await db
    .select()
    .from(feeTiers)
    .where(and(eq(feeTiers.year, year), eq(feeTiers.orgId, orgId)))
    .orderBy(asc(feeTiers.amount));

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">RV Fees</h1>
      <p className="text-base-content/60">
        Configure membership dues tiers for {year}. One or more tiers; names and amounts are configurable. Changes
        affect pay-dues and new signups.
      </p>

      <div className="grid gap-4 md:grid-cols-3">
        {feeTierRows
          .filter((t) => t.name !== "rv_30amp" && t.name !== "rv_50amp")
          .map((tier) => (
            <div key={tier.id} className="card bg-base-100 shadow">
              <div className="card-body">
                <h2 className="card-title">{tier.displayName}</h2>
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
    </div>
  );
}
