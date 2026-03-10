import { redirect } from "next/navigation";

import { and, asc, eq } from "drizzle-orm";

import { SectionCard } from "@/components/ui/section-card";
import { requireOrgContext } from "@/lib/auth/clerk";
import { hasAdminRole } from "@/lib/auth/roles";
import { db } from "@/lib/drizzle";
import { feeTiers, pricingWindows } from "@/lib/drizzle/schema/schema";

import { updatePricingWindow } from "./actions";

export default async function AdminPricingPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  const windows = await db
    .select({
      id: pricingWindows.id,
      name: pricingWindows.name,
      startsAt: pricingWindows.startsAt,
      endsAt: pricingWindows.endsAt,
      baseAmount: pricingWindows.baseAmount,
      minAmount: pricingWindows.minAmount,
      maxAmount: pricingWindows.maxAmount,
      feeTier: {
        name: feeTiers.name,
        displayName: feeTiers.displayName,
      },
    })
    .from(pricingWindows)
    .leftJoin(feeTiers, eq(pricingWindows.feeTierId, feeTiers.id))
    .where(and(eq(pricingWindows.year, year), eq(pricingWindows.orgId, orgId)))
    .orderBy(asc(pricingWindows.startsAt));

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Pricing Windows</h1>
      <p className="text-base-content/60">
        Configure time-based pricing (early bird, regular, late) for each fee tier.
      </p>

      <SectionCard title="Pricing Windows" noPadding>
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
              {windows.map((window) => (
                <tr key={window.id}>
                  <td>{window.feeTier?.displayName}</td>
                  <td>
                    <form
                      action={async (fd: FormData) => {
                        "use server";
                        await updatePricingWindow.bind(null, window.id)(fd);
                      }}
                    >
                      <input name="name" defaultValue={window.name} className="input input-bordered input-sm w-32" />
                      <input type="hidden" name="starts_at" value={window.startsAt || ""} />
                      <input type="hidden" name="ends_at" value={window.endsAt || ""} />
                      <input type="hidden" name="base_amount" value={window.baseAmount} />
                    </form>
                  </td>
                  <td>
                    <input
                      type="date"
                      defaultValue={window.startsAt?.split("T")[0]}
                      className="input input-bordered input-sm w-36"
                    />
                  </td>
                  <td>
                    <input
                      type="date"
                      defaultValue={window.endsAt?.split("T")[0]}
                      className="input input-bordered input-sm w-36"
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      defaultValue={window.baseAmount}
                      className="input input-bordered input-sm w-24"
                    />
                  </td>
                  <td className="text-base-content/60 text-sm">
                    {window.minAmount && window.maxAmount ? `$${window.minAmount} - $${window.maxAmount}` : "-"}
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
      </SectionCard>
    </div>
  );
}
