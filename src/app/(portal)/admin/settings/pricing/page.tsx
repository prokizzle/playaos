import { redirect } from "next/navigation";

import { hasAdminRole } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

import { updatePricingWindow } from "./actions";

export default async function AdminPricingPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const supabase = await createClient();
  const year = new Date().getFullYear();

  const { data: windows } = await supabase
    .from("pricing_windows")
    .select(`
      *,
      fee_tier:fee_tiers(name, display_name)
    `)
    .eq("year", year)
    .order("starts_at", { ascending: true });

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Pricing Windows</h1>
      <p className="text-base-content/60">
        Configure time-based pricing (early bird, regular, late) for each fee tier.
      </p>

      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Fee Tier</th>
              <th>Window Name</th>
              <th>Start Date</th>
              <th>End Date</th>
              <th>Amount</th>
              <th>Sliding Scale</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {windows?.map((window) => (
              <tr key={window.id}>
                <td>{window.fee_tier?.display_name}</td>
                <td>
                  <form action={updatePricingWindow.bind(null, window.id)}>
                    <input name="name" defaultValue={window.name} className="input input-bordered input-sm w-32" />
                    <input type="hidden" name="starts_at" value={window.starts_at || ""} />
                    <input type="hidden" name="ends_at" value={window.ends_at || ""} />
                    <input type="hidden" name="base_amount" value={window.base_amount} />
                  </form>
                </td>
                <td>
                  <input
                    type="date"
                    defaultValue={window.starts_at?.split("T")[0]}
                    className="input input-bordered input-sm w-36"
                  />
                </td>
                <td>
                  <input
                    type="date"
                    defaultValue={window.ends_at?.split("T")[0]}
                    className="input input-bordered input-sm w-36"
                  />
                </td>
                <td>
                  <input
                    type="number"
                    defaultValue={window.base_amount}
                    className="input input-bordered input-sm w-24"
                  />
                </td>
                <td className="text-base-content/60 text-sm">
                  {window.min_amount && window.max_amount ? `$${window.min_amount} - $${window.max_amount}` : "-"}
                </td>
                <td>
                  <button type="button" className="btn btn-outline btn-sm">
                    Save
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
