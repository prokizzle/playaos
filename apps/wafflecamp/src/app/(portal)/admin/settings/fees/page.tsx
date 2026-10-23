import { redirect } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { hasAdminRole } from "@/lib/auth/roles";
import { requirePlayaosFinance } from "@/lib/playaos/finance-request";

import { updateFeeTier } from "./actions";

export default async function AdminRvFeesPage() {
  if (!(await hasAdminRole("finance"))) redirect("/admin");
  const domains = await requirePlayaosFinance();
  const { year, feeTiers: rows } = await domains.campSettings.admin();
  const feeTiers = rows.map((tier) => ({ ...tier, display_name: tier.displayName }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="RV Fees"
        subtitle={`Configure RV addon fee amounts for ${year}. Changes apply to new RV registrations.`}
      />

      <div className="grid gap-4 md:grid-cols-2">
        {feeTiers?.map((tier) => (
          <div key={tier.id} className="card bg-base-100 shadow">
            <div className="card-body">
              <h2 className="card-title">{tier.display_name}</h2>
              <form action={updateFeeTier.bind(null, tier.id)} className="space-y-4">
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor={`display_name_${tier.id}`}>
                    Display Name
                  </label>
                  <input
                    id={`display_name_${tier.id}`}
                    name="display_name"
                    defaultValue={tier.display_name}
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
                <button type="submit" className="btn btn-primary btn-sm">
                  Save
                </button>
              </form>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
