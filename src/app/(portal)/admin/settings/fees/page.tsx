import { redirect } from "next/navigation";

import { hasAdminRole } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

import { updateFeeTier } from "./actions";

export default async function AdminFeesPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const supabase = await createClient();
  const year = new Date().getFullYear();

  const { data: feeTiers } = await supabase
    .from("fee_tiers")
    .select("*")
    .eq("year", year)
    .eq("is_active", true)
    .order("amount", { ascending: true });

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Fee Tiers</h1>
      <p className="text-base-content/60">
        Configure membership fee tiers for {year}. Changes affect new signups only.
      </p>

      <div className="grid gap-4 md:grid-cols-3">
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
                    className="input input-bordered w-full"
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
                    className="input input-bordered w-full"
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
