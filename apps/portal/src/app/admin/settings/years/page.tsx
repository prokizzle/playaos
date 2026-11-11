import { Suspense } from "react";

import Link from "next/link";
import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { campYears, discountCodes, importantDates, inventoryItems, vendors } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { campYearsWithUnresolvedEvent } from "@playa-os/portal-data/settings/camp-year-lifecycle";
import { and, count, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";

import { CampYearEventParamNotices } from "@/components/camp-year-event-param-notices";

import { startCampYear } from "../../bookkeeping/actions";
import { StartCampYearButton } from "../../bookkeeping/components/start-camp-year-button";
import { resyncYear } from "./actions";
import { YearCards } from "./year-cards";

export const metadata: Metadata = {
  title: "Camp Years | Admin Settings",
};

export default async function YearsSettingsPage() {
  const { orgId, role } = await requireOrgContext();

  if (!["admin", "super_admin"].includes(role ?? "")) {
    redirect("/member/dashboard");
  }

  // Fetch all camp years
  const yearList = await dbAdmin.query.campYears.findMany({
    where: eq(campYears.orgId, orgId),
    orderBy: [desc(campYears.year)],
  });

  const yearNumbers = yearList.map((y) => y.year);

  // Fetch summary counts for each year
  const stats: Record<number, { vendors: number; inventory: number; discounts: number; dates: number }> = {};

  for (const yr of yearNumbers) {
    const [vendorCount, inventoryCount, discountCount, dateCount] = await Promise.all([
      dbAdmin
        .select({ value: count() })
        .from(vendors)
        .where(and(eq(vendors.year, yr), eq(vendors.orgId, orgId)))
        .then((r) => r[0]?.value ?? 0),
      dbAdmin
        .select({ value: count() })
        .from(inventoryItems)
        .where(and(eq(inventoryItems.year, yr), eq(inventoryItems.orgId, orgId)))
        .then((r) => r[0]?.value ?? 0),
      dbAdmin
        .select({ value: count() })
        .from(discountCodes)
        .where(and(eq(discountCodes.year, yr), eq(discountCodes.orgId, orgId)))
        .then((r) => r[0]?.value ?? 0),
      dbAdmin
        .select({ value: count() })
        .from(importantDates)
        .where(and(eq(importantDates.year, yr), eq(importantDates.orgId, orgId)))
        .then((r) => r[0]?.value ?? 0),
    ]);
    stats[yr] = {
      vendors: vendorCount,
      inventory: inventoryCount,
      discounts: discountCount,
      dates: dateCount,
    };
  }

  // Check which years have a "next year" already
  const yearSet = new Set(yearNumbers);
  const unresolvedEventYears = new Set(await campYearsWithUnresolvedEvent(orgId));

  const yearsWithContext = yearList.map((y) => ({
    year: y.year,
    status: y.status,
    started_at: y.startedAt,
    finalized_at: y.finalizedAt,
    rolled_from_year: y.rolledFromYear,
    lessons_learned: y.lessonsLearned,
    hasNextYear: yearSet.has(y.year + 1),
    eventLinkUnresolved: unresolvedEventYears.has(y.year),
    stats: stats[y.year] ?? { vendors: 0, inventory: 0, discounts: 0, dates: 0 },
  }));

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-bold text-2xl text-base-content">Camp Years</h1>
        <p className="mt-1 text-base-content/70">
          Manage year lifecycle — finalize completed years and roll data forward to start planning the next one.
        </p>
      </div>

      <div className="alert">
        <span>
          Year lifecycle management (finalize, rollover, activate) has moved to{" "}
          <Link href="/admin/bookkeeping" className="link link-primary">
            Bookkeeping
          </Link>
          .
        </span>
      </div>

      <Suspense>
        <CampYearEventParamNotices
          actions={{ resyncYear }}
          recheckableYears={yearList.filter((y) => y.status === "planning" || y.status === "active").map((y) => y.year)}
        />
      </Suspense>

      <YearCards years={yearsWithContext} emptyAction={<StartCampYearButton actions={{ startCampYear }} />} />
    </div>
  );
}
