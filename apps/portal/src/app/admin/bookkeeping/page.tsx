import { Suspense } from "react";

import { redirect } from "next/navigation";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { getActiveYear, getPlanningYear } from "@playa-os/portal-data/queries/active-year";
import { NoActiveYearBanner } from "@playa-os/portal-ui/admin/no-active-year-banner";
import type { Metadata } from "next";

import { CloseYearButton } from "./components/close-year-button";
import { ExportButton } from "./components/export-button";
import { YearSummaryCards } from "./components/year-summary-cards";

export const metadata: Metadata = {
  title: "Active Year | Bookkeeping",
};

export default async function BookkeepingPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin/dashboard");
  }

  const { orgId } = await requireAdminContext();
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
        <div className="flex gap-2">
          <ExportButton year={activeYear.year} />
          <CloseYearButton year={activeYear.year} />
        </div>
      </div>

      <Suspense fallback={<div className="skeleton h-32 w-full" />}>
        <YearSummaryCards orgId={orgId} year={activeYear.year} />
      </Suspense>
    </div>
  );
}
