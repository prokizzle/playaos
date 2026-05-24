import { redirect } from "next/navigation";

import { db } from "@playa-os/db/client";
import { discountCodes } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { and, desc, eq } from "drizzle-orm";

import { createDiscountCode, toggleDiscountCode } from "./actions";

export default async function AdminDiscountsPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  const codes = await db
    .select()
    .from(discountCodes)
    .where(and(eq(discountCodes.year, year), eq(discountCodes.orgId, orgId)))
    .orderBy(desc(discountCodes.createdAt));

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Discount Codes</h1>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Create New Code</h2>
          <form
            action={async (fd: FormData) => {
              "use server";
              await createDiscountCode(fd);
            }}
            className="grid gap-4 md:grid-cols-4"
          >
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
              <button type="submit" className="btn btn-primary">
                Create
              </button>
            </div>
          </form>
        </div>
      </div>

      <SectionCard title="Active Codes" noPadding>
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
                        await toggleDiscountCode(code.id, !code.isActive);
                      }}
                    >
                      <button type="submit" className="btn btn-outline btn-sm">
                        {code.isActive ? "Deactivate" : "Activate"}
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}
