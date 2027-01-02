import { type ReactNode, Suspense } from "react";

import Link from "next/link";
import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { unverifiedImportedYears } from "@playa-os/portal-data/settings/camp-year-import-intent";
import {
  getActiveYear,
  getPlanningYears,
  hasNoCampYears,
} from "@playa-os/portal-data/settings/camp-year-lifecycle-reads";
import { NoActiveYearBanner } from "@playa-os/portal-ui/admin/no-active-year-banner";
import { Button } from "@playaos/ui-kit";
import type { Metadata } from "next";

import { CampYearEventParamNotices } from "@/components/camp-year-event-param-notices";
import { financeScopeActor } from "@/lib/finance-event-scope";

import { resyncYear } from "../settings/years/actions";
import { activateYear, closeYear, startCampYear } from "./actions";
import { ActivateYearButton } from "./components/activate-year-button";
import { CloseYearButton } from "./components/close-year-button";
import { ExportButton } from "./components/export-button";
import { FeeTierReminder } from "./components/fee-tier-reminder";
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

  const { orgId, profileId, role } = await requireAdminContext();
  const activeYear = await getActiveYear(orgId);

  if (!activeYear) {
    const planningYears = await getPlanningYears(orgId);
    const [planningYear] = planningYears;

    // The only planning year can be made active here. With several, the admin picks one in Camp Years:
    // activation cannot be undone. An org with zero camp years has no lifecycle to
    // enter, so offer a one-click "Start Camp Year" CTA instead of the archive link.
    let action: ReactNode;
    if (planningYears.length > 1) {
      action = (
        <Button asChild variant="warning" size="sm">
          <Link href="/admin/settings/years">Choose a year in Camp Years</Link>
        </Button>
      );
    } else if (planningYear) {
      const importUnverified = (await unverifiedImportedYears(dbAdmin, orgId)).includes(planningYear);
      action = (
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/admin/bookkeeping/setup" className="link text-sm">
            Review {planningYear} setup
          </Link>
          <ActivateYearButton year={planningYear} importUnverified={importUnverified} actions={{ activateYear }} />
        </div>
      );
    } else if (await hasNoCampYears(orgId)) {
      action = <StartCampYearButton actions={{ startCampYear }} />;
    }

    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Bookkeeping</h1>
        <Suspense>
          <CampYearEventParamNotices actions={{ resyncYear }} recheckableYears={planningYears} />
        </Suspense>
        <NoActiveYearBanner hasPlanningYear={planningYears.length > 0} action={action} />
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

      <Suspense>
        <FeeTierReminder actor={financeScopeActor({ orgId, profileId, role }, hasFinance)} year={activeYear.year} />
      </Suspense>

      <Suspense fallback={<div className="skeleton h-32 w-full" />}>
        <YearSummaryCards orgId={orgId} year={activeYear.year} />
      </Suspense>
    </div>
  );
}
