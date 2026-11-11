import Link from "next/link";
import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { campYears } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { getCampYearFinanceSummaries } from "@playa-os/portal-data/queries/year-financial-summary";
import { Button } from "@playaos/ui-kit";
import { and, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";

import { UnplacedEventsNote } from "../components/year-summary-cards";
export const metadata: Metadata = {
  title: "Year Archive | Bookkeeping",
};

export default async function YearArchivePage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin/dashboard");
  }

  const { orgId } = await requireAdminContext();

  // Fetch all finalized years
  const finalizedYears = await dbAdmin.query.campYears.findMany({
    where: and(eq(campYears.orgId, orgId), eq(campYears.status, "finalized")),
    orderBy: [desc(campYears.year)],
  });

  // Whole camp years: annual rows plus every event of each year, in a fixed set of queries.
  const summaries = await getCampYearFinanceSummaries(
    orgId,
    finalizedYears.map((cy) => cy.year),
  );

  // Merge finalized dates with summaries
  const finalizedAtByYear = new Map(finalizedYears.map((cy) => [cy.year, cy.finalizedAt]));
  const yearSummaries = summaries.map((s) => ({
    ...s,
    finalizedAt: finalizedAtByYear.get(s.year) ?? null,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-2xl">Year Archive</h1>
        <p className="text-base-content/70">Finalized camp years with financial summaries.</p>
        <UnplacedEventsNote count={summaries[0]?.eventsWithoutYear.length ?? 0} />
      </div>

      {yearSummaries.length === 0 ? (
        <div className="alert">
          <span>No finalized years yet. Years are archived when closed from the Active Year page.</span>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Year</th>
                <th>Revenue</th>
                <th>Budget</th>
                <th>Vendor Payments</th>
                <th>Finalized</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {yearSummaries.map((ys) => (
                <tr key={ys.year} className="hover">
                  <td className="font-bold">{ys.year}</td>
                  <td>${ys.revenue.toLocaleString()}</td>
                  <td>${ys.budgetTotal.toLocaleString()}</td>
                  <td>${ys.vendorPaid.toLocaleString()}</td>
                  <td>
                    {ys.finalizedAt
                      ? new Date(ys.finalizedAt).toLocaleDateString("en-US", {
                          year: "numeric",
                          month: "short",
                          day: "numeric",
                        })
                      : "—"}
                  </td>
                  <td>
                    <Button asChild variant="ghost" size="sm">
                      <Link href={`/admin/bookkeeping/archive/${ys.year}`}>View</Link>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
