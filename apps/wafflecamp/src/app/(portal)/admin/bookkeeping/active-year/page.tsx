import { redirect } from "next/navigation";

import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { getPlayaos } from "@/lib/playaos";
import { getMemberToken } from "@/lib/playaos/token";

import { YearCard } from "./year-card";

export const metadata: Metadata = {
  title: "Active Year | Bookkeeping",
};

export default async function ActiveYearPage() {
  // Admin access is enforced by the (portal)/admin layout (PLA-1189); the page
  // only needs the member token to reach the facade.
  const memberToken = await getMemberToken();
  if (!memberToken) {
    redirect("/login");
  }

  // Camp years + per-year counts through the facade (PLA-1189).
  const yearList = await getPlayaos(memberToken).bookkeeping.listYears();
  const yearSet = new Set(yearList.map((y) => y.year));

  // Show active/planning years, plus recently-closed years awaiting next-year creation
  const relevantYears = yearList.filter((y) => y.status !== "finalized" || !yearSet.has(y.year + 1));

  const yearsWithContext = relevantYears.map((y) => ({
    ...y,
    hasNextYear: yearSet.has(y.year + 1),
    stats: { members: y.memberCount, dates: y.dateCount },
  }));

  return (
    <div className="space-y-6">
      <PageHeader title="Active Year" subtitle="Open, close, and roll over the current camp year." />
      <div role="alert" className="alert border-primary/30 bg-primary/10">
        <span className="text-sm">
          Year-close workflow: close the active year, then start planning the next year. New planning years clone key
          dates; attendance and assignments reset for the new season.
        </span>
      </div>

      {yearsWithContext.length === 0 ? (
        <div className="rounded-lg border border-base-300 bg-base-100 p-8 text-center text-base-content/50">
          No active year found. Contact a developer to seed initial data.
        </div>
      ) : (
        <div className="space-y-6">
          {yearsWithContext.map((year) => (
            <YearCard key={year.year} year={year} />
          ))}
        </div>
      )}
    </div>
  );
}
