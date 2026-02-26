import { redirect } from "next/navigation";

import { hasAdminRole } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

import { createDiscountCode, toggleDiscountCode } from "./actions";

export default async function AdminDiscountsPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const supabase = await createClient();
  const year = new Date().getFullYear();

  const { data: codes } = await supabase
    .from("discount_codes")
    .select("*")
    .eq("year", year)
    .order("created_at", { ascending: false });

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Discount Codes</h1>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Create New Code</h2>
          <form action={createDiscountCode} className="grid gap-4 md:grid-cols-4">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="code">
                Code
              </label>
              <input id="code" name="code" placeholder="EARLYBIRD" required className="input input-bordered w-full" />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="discount_type">
                Type
              </label>
              <select name="discount_type" defaultValue="fixed" className="select select-bordered w-full">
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
                className="input input-bordered w-full"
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
                className="input input-bordered w-full"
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
                className="input input-bordered w-full"
              />
            </fieldset>
            <div className="flex items-end">
              <button type="submit" className="btn btn-primary">
                Create
              </button>
            </div>
          </form>
        </div>
      </div>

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
            {codes?.map((code) => (
              <tr key={code.id}>
                <td className="font-bold font-mono">{code.code}</td>
                <td>{code.description || "-"}</td>
                <td>
                  {code.discount_type === "fixed" && `$${code.discount_value} off`}
                  {code.discount_type === "percent" && `${code.discount_value}% off`}
                  {code.discount_type === "set_price" && `$${code.discount_value} flat`}
                </td>
                <td>
                  {code.current_uses}/{code.max_uses || "∞"}
                </td>
                <td>
                  <span className={`badge ${code.is_active ? "badge-success" : "badge-ghost"}`}>
                    {code.is_active ? "Active" : "Inactive"}
                  </span>
                </td>
                <td>
                  <form action={toggleDiscountCode.bind(null, code.id, !code.is_active)}>
                    <button type="submit" className="btn btn-outline btn-sm">
                      {code.is_active ? "Deactivate" : "Activate"}
                    </button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
