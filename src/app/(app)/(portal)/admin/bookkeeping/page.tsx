import { Suspense } from "react";

import { redirect } from "next/navigation";

import type { Metadata } from "next";

import { requireOrgContext } from "@/lib/auth/clerk";
import { hasAdminRole } from "@/lib/auth/roles";
import { getActiveYear, getPlanningYear } from "@/lib/queries/active-year";

import { NoActiveYearBanner } from "./components/no-active-year-banner";
import { YearSummaryCards } from "./components/year-summary-cards";

export const metadata: Metadata = {
  title: "Active Year | Bookkeeping",
};

export default async function BookkeepingPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin/dashboard");
  }

  const { orgId } = await requireOrgContext();
  const activeYear = await getActiveYear(orgId);

  if (!activeYear) {
    const planningYear = await getPlanningYear(orgId);
    return (
      <div className="container space-y-6 py-6">
        <h1 className="font-bold text-2xl">Bookkeeping</h1>
        <NoActiveYearBanner hasPlanningYear={!!planningYear} />
      </div>
    );
  }

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-bold text-2xl">Active Year: {activeYear.year}</h1>
          <p className="text-base-content/70">Financial overview for the current camp year.</p>
        </div>
        <div className="flex gap-2">{/* Export and Close Year buttons — wired in PLA-142 and PLA-143 */}</div>
      </div>

      <Suspense fallback={<div className="skeleton h-32 w-full" />}>
        <YearSummaryCards orgId={orgId} year={activeYear.year} />
      </Suspense>
    </div>
  );
}
