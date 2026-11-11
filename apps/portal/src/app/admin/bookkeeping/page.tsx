import { type ReactNode, Suspense } from "react";

import { redirect } from "next/navigation";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import {
  getActiveYear,
  getPlanningYear,
  hasNoCampYears,
} from "@playa-os/portal-data/settings/camp-year-lifecycle-reads";
import { NoActiveYearBanner } from "@playa-os/portal-ui/admin/no-active-year-banner";
import type { Metadata } from "next";

import { CampYearEventParamNotices } from "@/components/camp-year-event-param-notices";

import { resyncYear } from "../settings/years/actions";
import { closeYear, startCampYear } from "./actions";
import { CloseYearButton } from "./components/close-year-button";
import { ExportButton } from "./components/export-button";
import { StartCampYearButton } from "./components/start-camp-year-button";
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

    // Bootstrap case: an org with zero camp years has no lifecycle to enter, so
    // offer a one-click "Start Camp Year" CTA instead of the archive link.
    let bootstrapAction: ReactNode;
    if (!planningYear && (await hasNoCampYears(orgId))) {
      bootstrapAction = <StartCampYearButton actions={{ startCampYear }} />;
    }

    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Bookkeeping</h1>
        <Suspense>
          <CampYearEventParamNotices
            actions={{ resyncYear }}
            recheckableYears={planningYear ? [planningYear.year] : []}
          />
        </Suspense>
        <NoActiveYearBanner hasPlanningYear={!!planningYear} action={bootstrapAction} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-bold text-2xl">Active Year: {activeYear.year}</h1>
          <p className="text-base-content/70">Financial overview for the current camp year.</p>
        </div>
        <div className="flex gap-2">
          <ExportButton year={activeYear.year} />
          <CloseYearButton year={activeYear.year} actions={{ closeYear }} />
        </div>
      </div>

      <Suspense>
        <CampYearEventParamNotices actions={{ resyncYear }} recheckableYears={[activeYear.year]} />
      </Suspense>

      <Suspense fallback={<div className="skeleton h-32 w-full" />}>
        <YearSummaryCards orgId={orgId} year={activeYear.year} />
      </Suspense>
    </div>
  );
}
