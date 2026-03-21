import Link from "next/link";
import { redirect } from "next/navigation";

import { and, asc, eq } from "drizzle-orm";
import { ArrowRight, Settings } from "lucide-react";
import type { Metadata } from "next";

import { requireOrgContext } from "@/lib/auth/clerk";
import { hasAdminRole } from "@/lib/auth/roles";
import { db } from "@/lib/drizzle";
import { feeTiers, pricingWindows } from "@/lib/drizzle/schema/schema";
import { getPlanningYear } from "@/lib/queries/active-year";

export const metadata: Metadata = {
  title: "Year Setup | Bookkeeping",
};

export default async function YearSetupPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin/dashboard");
  }

  const { orgId } = await requireOrgContext();
  const planningYear = await getPlanningYear(orgId);

  if (!planningYear) {
    redirect("/admin/bookkeeping");
  }

  const year = planningYear.year;

  // Fetch fee tiers and pricing windows for this year
  const [tiers, windows] = await Promise.all([
    db.query.feeTiers.findMany({
      where: and(eq(feeTiers.year, year), eq(feeTiers.orgId, orgId)),
      orderBy: [asc(feeTiers.displayName)],
    }),
    db.query.pricingWindows.findMany({
      where: and(eq(pricingWindows.year, year), eq(pricingWindows.orgId, orgId)),
      orderBy: [asc(pricingWindows.startsAt)],
    }),
  ]);

  const hasFeeTiers = tiers.length > 0;

  return (
    <div className="container space-y-6 py-6">
      <div>
        <h1 className="font-bold text-2xl">{year} Setup</h1>
        <p className="text-base-content/70">
          Prepare the {year} camp year before activating it.
          {planningYear.rolledFromYear && <> Rolled forward from {planningYear.rolledFromYear}.</>}
        </p>
      </div>

      {/* Fee Tiers */}
      <div className="card bg-base-200">
        <div className="card-body">
          <div className="flex items-center justify-between">
            <h2 className="card-title text-lg">Fee Tiers</h2>
            <Link href={`/admin/settings/fees?year=${year}`} className="btn btn-ghost btn-sm">
              <Settings className="h-4 w-4" />
              Edit in Settings
            </Link>
          </div>

          {tiers.length === 0 ? (
            <div className="alert alert-warning mt-2">
              <span>No fee tiers configured for {year}. Add fee tiers before activating this year.</span>
            </div>
          ) : (
            <div className="overflow-x-auto mt-2">
              <table className="table table-sm">
                <thead>
                  <tr>
                    <th>Tier</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {tiers.map((tier) => (
                    <tr key={tier.id}>
                      <td>{tier.displayName}</td>
                      <td>${Number(tier.amount).toLocaleString()}</td>
                      <td>
                        <span className={`badge badge-sm ${tier.isActive ? "badge-success" : "badge-ghost"}`}>
                          {tier.isActive ? "Active" : "Inactive"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Pricing Windows */}
      <div className="card bg-base-200">
        <div className="card-body">
          <div className="flex items-center justify-between">
            <h2 className="card-title text-lg">Pricing Windows</h2>
            <Link href={`/admin/settings/pricing?year=${year}`} className="btn btn-ghost btn-sm">
              <Settings className="h-4 w-4" />
              Edit in Settings
            </Link>
          </div>

          {windows.length === 0 ? (
            <p className="mt-2 text-base-content/60 text-sm">No pricing windows configured for {year}.</p>
          ) : (
            <div className="overflow-x-auto mt-2">
              <table className="table table-sm">
                <thead>
                  <tr>
                    <th>Window</th>
                    <th>Start</th>
                    <th>End</th>
                    <th>Base Amount</th>
                    <th>Sliding Scale</th>
                  </tr>
                </thead>
                <tbody>
                  {windows.map((w) => (
                    <tr key={w.id}>
                      <td>{w.name}</td>
                      <td>{new Date(w.startsAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</td>
                      <td>{new Date(w.endsAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</td>
                      <td>${Number(w.baseAmount).toLocaleString()}</td>
                      <td>
                        {w.minAmount && w.maxAmount
                          ? `$${Number(w.minAmount).toLocaleString()} – $${Number(w.maxAmount).toLocaleString()}`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Activate Year */}
      <div className="card bg-base-100 border border-primary/30">
        <div className="card-body">
          <h2 className="card-title text-lg">Ready to activate?</h2>
          <p className="text-base-content/70 text-sm">
            Activating {year} will make it the current operating year. Finance pages (Payments, Dues, Budget, Vendors)
            will operate against this year.
          </p>
          {!hasFeeTiers ? (
            <div className="alert alert-warning mt-2">
              <span>Add at least one fee tier before activating.</span>
            </div>
          ) : (
            <div className="card-actions mt-2">
              {/* Activate button — wired in PLA-143 */}
              <button type="button" className="btn btn-primary" disabled>
                <ArrowRight className="h-4 w-4" />
                Activate {year}
              </button>
              <p className="text-base-content/50 text-xs">Button will be enabled once lifecycle actions are wired.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
