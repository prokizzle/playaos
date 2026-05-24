import Link from "next/link";

import { db } from "@playa-os/db/client";
import { buildWeekHeadcount, dailyHeadcount, strikeCrewHeadcount, tshirtSizeTotals } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { and, eq, gte, lte } from "drizzle-orm";
import { Users } from "lucide-react";
import type { Metadata } from "next";

import { MealsSection } from "./meals-section";

export const metadata: Metadata = {
  title: "Headcounts | Admin",
  description: "Meals, build week, event week, and strike headcounts",
};

/** Event phase bounds (Aug 25–Sep 1) for a given data year — keep in sync with aggregate view cutoffs. */
function eventPhaseDateBounds(year: number): { start: string; end: string } {
  return { start: `${year}-08-25`, end: `${year}-09-01` };
}

function formatDate(dateStr: string): string {
  const date = new Date(`${dateStr}T12:00:00`);
  return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

export default async function HeadcountsPage() {
  const { orgId } = await requireAdminContext();
  // Single year source — event bounds + year-range filter must agree, so
  // compute once. Build / strike / t-shirt aggregates are pgViews that
  // already collapse per-org to the current planning year.
  const year = new Date().getFullYear();
  const { start: eventStart, end: eventEnd } = eventPhaseDateBounds(year);
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const [dailyRows, buildWeekRows, strikeRows, tshirtRows] = await Promise.all([
    db
      .select()
      .from(dailyHeadcount)
      .where(
        and(
          eq(dailyHeadcount.orgId, orgId),
          gte(dailyHeadcount.dateValue, yearStart),
          lte(dailyHeadcount.dateValue, yearEnd),
        ),
      )
      .orderBy(dailyHeadcount.dateValue),
    db.select().from(buildWeekHeadcount).where(eq(buildWeekHeadcount.orgId, orgId)),
    db.select().from(strikeCrewHeadcount).where(eq(strikeCrewHeadcount.orgId, orgId)),
    db.select().from(tshirtSizeTotals).where(eq(tshirtSizeTotals.orgId, orgId)),
  ]);

  const dailyHeadcountData = dailyRows;
  const buildWeek = buildWeekRows[0] ?? null;
  const strikeCrew = strikeRows[0] ?? null;
  const tshirtSizes = tshirtRows;
  const totalShirts = tshirtSizes.reduce((sum, r) => sum + (r.count ?? 0), 0);

  const eventDays = dailyHeadcountData.filter(
    (d) => d.dateValue && d.dateValue >= eventStart && d.dateValue <= eventEnd,
  );

  const peakCount = eventDays.length > 0 ? Math.max(...eventDays.map((d) => d.totalPresent ?? 0)) : null;
  const peakDay = peakCount != null ? eventDays.find((d) => (d.totalPresent ?? 0) === peakCount) : null;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-bold text-3xl">Headcounts</h1>
        <p className="text-base-content/60">Meals, build week, event week, and strike</p>
      </div>

      {/* Meals (with day selector) */}
      <SectionCard title="Meals">
        <p className="mb-4 text-base-content/60 text-sm">Headcount and dietary breakdown by selected day</p>
        <MealsSection days={dailyHeadcountData} />
      </SectionCard>

      {/* Build week */}
      <SectionCard title="Build Week">
        <p className="mb-4 text-base-content/60 text-sm">Early arrival / SAP headcount</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-lg border bg-warning/5 p-4">
            <div className="text-base-content/60 text-sm">SAP count</div>
            <p className="font-mono font-semibold text-2xl">{buildWeek?.sapCount ?? 0}</p>
          </div>
          <div className="rounded-lg border bg-warning/5 p-4">
            <div className="text-base-content/60 text-sm">Confirmed build week</div>
            <p className="font-mono font-semibold text-2xl">{buildWeek?.confirmedBuildWeek ?? 0}</p>
          </div>
          <div className="rounded-lg border bg-warning/5 p-4">
            <div className="text-base-content/60 text-sm">With build arrival date</div>
            <p className="font-mono font-semibold text-2xl">{buildWeek?.hasBuildArrival ?? 0}</p>
          </div>
        </div>
      </SectionCard>

      {/* Event week daily census */}
      <SectionCard title="Event Week">
        <p className="mb-4 text-base-content/60 text-sm">
          Daily census {formatDate(eventStart)} – {formatDate(eventEnd)}
        </p>
        {peakCount != null && peakDay?.dateValue && (
          <div className="mb-4 rounded-lg border border-primary/20 bg-primary/5 p-4">
            <div className="text-base-content/60 text-sm">Peak headcount</div>
            <p className="font-mono font-semibold text-2xl">
              {peakCount} on {formatDate(peakDay.dateValue)}
            </p>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="table-sm table">
            <thead>
              <tr>
                <th>Date</th>
                <th className="text-right">Present</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {/* eventDays inherits the drizzle orderBy from the dailyHeadcount query. */}
              {eventDays.map((d) => (
                <tr key={d.dateValue} className="hover">
                  <td className="font-medium">
                    <Link href={`/admin/headcounts/${d.dateValue}`} className="link">
                      {formatDate(d.dateValue ?? "")}
                    </Link>
                  </td>
                  <td className="text-right font-mono">{d.totalPresent ?? 0}</td>
                  <td className="text-right">
                    <Link href={`/admin/headcounts/${d.dateValue}`} className="btn btn-ghost btn-xs">
                      View
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {eventDays.length === 0 && (
          <p className="text-base-content/60 text-sm">No daily headcount data for event week.</p>
        )}
      </SectionCard>

      {/* Strike */}
      <SectionCard title="Strike">
        <p className="mb-4 text-base-content/60 text-sm">
          Strike crew headcount (staying after event or marked strike)
        </p>
        <div className="rounded-lg border bg-info/5 p-4">
          <div className="flex items-center gap-2 text-base-content/60 text-sm">
            <Users className="h-4 w-4" />
            <span>Strike crew count</span>
          </div>
          <p className="mt-1 font-mono font-semibold text-2xl">{strikeCrew?.strikeCrewCount ?? 0}</p>
        </div>
      </SectionCard>

      {/* T-Shirts */}
      <SectionCard
        title="T-Shirts"
        actions={
          <Link href="/admin/headcounts/tshirts" className="btn btn-ghost btn-sm">
            View details
          </Link>
        }
      >
        <p className="mb-4 text-base-content/60 text-sm">Size breakdown for swag ordering</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border bg-secondary/5 p-4">
            <div className="text-base-content/60 text-sm">Total shirts</div>
            <p className="font-mono font-semibold text-2xl">{totalShirts}</p>
          </div>
          {tshirtSizes
            .filter((r) => r.size !== "Not specified" && (r.count ?? 0) > 0)
            .slice(0, 3)
            .map((r) => (
              <div key={r.size} className="rounded-lg border bg-secondary/5 p-4">
                <div className="text-base-content/60 text-sm">{r.size}</div>
                <p className="font-mono font-semibold text-2xl">{r.count ?? 0}</p>
              </div>
            ))}
        </div>
      </SectionCard>
    </div>
  );
}
