import Link from "next/link";

import { and, eq, inArray } from "drizzle-orm";
import { ArrowLeft, CalendarDays } from "lucide-react";
import type { Metadata } from "next";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { memberCampYears, profiles } from "@/lib/drizzle/schema/schema";

export const metadata: Metadata = {
  title: "Arrival & Departure Headcount | Admin",
  description: "Member arrival and departure date distribution",
};

function formatDate(dateStr: string): string {
  const date = new Date(`${dateStr}T12:00:00`);
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export default async function ArrivalsHeadcountPage() {
  const { orgId } = await requireOrgContext();
  const currentYear = new Date().getFullYear();

  // Get camp year data for attending members
  const campYears = await db
    .select({
      userId: memberCampYears.userId,
      arrivalDate: memberCampYears.arrivalDate,
      departureDate: memberCampYears.departureDate,
      buildArrivalDate: memberCampYears.buildArrivalDate,
    })
    .from(memberCampYears)
    .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, currentYear)));

  const campYearUserIds = campYears.map((cy) => cy.userId);
  const campYearMap = new Map(campYears.map((cy) => [cy.userId, cy]));

  // Get profile names for attending members
  const profilesData =
    campYearUserIds.length > 0
      ? await db
          .select({ id: profiles.id, name: profiles.name })
          .from(profiles)
          .where(
            and(
              eq(profiles.orgId, orgId),
              inArray(profiles.role, ["member", "admin", "super_admin"]),
              inArray(profiles.id, campYearUserIds),
            ),
          )
      : [];

  const allMembers = profilesData
    .map((p) => {
      const cy = campYearMap.get(p.id);
      return {
        id: p.id,
        name: p.name,
        arrival_date: cy?.arrivalDate ?? null,
        departure_date: cy?.departureDate ?? null,
        build_arrival_date: cy?.buildArrivalDate ?? null,
      };
    })
    .sort((a, b) => (a.arrival_date ?? "").localeCompare(b.arrival_date ?? ""));
  const total = allMembers.length;

  // Arrival date distribution
  const arrivalCounts = new Map<string, number>();
  let noArrival = 0;
  for (const m of allMembers) {
    if (m.arrival_date) {
      arrivalCounts.set(m.arrival_date, (arrivalCounts.get(m.arrival_date) ?? 0) + 1);
    } else {
      noArrival++;
    }
  }
  const arrivalDates = Array.from(arrivalCounts.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }));

  // Departure date distribution
  const departureCounts = new Map<string, number>();
  let noDeparture = 0;
  for (const m of allMembers) {
    if (m.departure_date) {
      departureCounts.set(m.departure_date, (departureCounts.get(m.departure_date) ?? 0) + 1);
    } else {
      noDeparture++;
    }
  }
  const departureDates = Array.from(departureCounts.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }));

  // Build arrival date distribution
  const buildCounts = new Map<string, number>();
  let _noBuild = 0;
  for (const m of allMembers) {
    if (m.build_arrival_date) {
      buildCounts.set(m.build_arrival_date, (buildCounts.get(m.build_arrival_date) ?? 0) + 1);
    } else {
      _noBuild++;
    }
  }
  const buildDates = Array.from(buildCounts.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }));

  const maxArrival = Math.max(...arrivalDates.map((d) => d.count), 1);
  const maxDeparture = Math.max(...departureDates.map((d) => d.count), 1);
  const maxBuild = Math.max(...buildDates.map((d) => d.count), 1);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link href="/admin/headcounts" className="btn btn-ghost btn-sm">
          <ArrowLeft className="h-4 w-4" />
          Headcounts
        </Link>
      </div>

      <div>
        <h1 className="flex items-center gap-2 font-bold text-3xl">
          <CalendarDays className="h-8 w-8" />
          Arrivals & Departures
        </h1>
        <p className="text-base-content/60">When {total} confirmed members are arriving and leaving</p>
      </div>

      {/* Arrival Dates */}
      <div className="card border bg-base-100">
        <div className="card-body">
          <h2 className="card-title">Arrival Dates</h2>
          {arrivalDates.length === 0 ? (
            <p className="py-4 text-center text-base-content/60">No arrival dates set yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="text-right">Members</th>
                    <th>Distribution</th>
                  </tr>
                </thead>
                <tbody>
                  {arrivalDates.map((row) => (
                    <tr key={row.date}>
                      <td className="font-medium">
                        <Link href={`/admin/headcounts/${row.date}`} className="link">
                          {formatDate(row.date)}
                        </Link>
                      </td>
                      <td className="text-right font-mono">{row.count}</td>
                      <td>
                        <div className="h-4 w-full max-w-xs rounded-full bg-base-200">
                          <div
                            className="h-4 rounded-full bg-success"
                            style={{
                              width: `${(row.count / maxArrival) * 100}%`,
                            }}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                  {noArrival > 0 && (
                    <tr className="text-base-content/50">
                      <td className="italic">Not set</td>
                      <td className="text-right font-mono">{noArrival}</td>
                      <td />
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-base-300 border-t-2 font-semibold">
                    <td>Total</td>
                    <td className="text-right font-mono">{total}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Departure Dates */}
      <div className="card border bg-base-100">
        <div className="card-body">
          <h2 className="card-title">Departure Dates</h2>
          {departureDates.length === 0 ? (
            <p className="py-4 text-center text-base-content/60">No departure dates set yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="text-right">Members</th>
                    <th>Distribution</th>
                  </tr>
                </thead>
                <tbody>
                  {departureDates.map((row) => (
                    <tr key={row.date}>
                      <td className="font-medium">{formatDate(row.date)}</td>
                      <td className="text-right font-mono">{row.count}</td>
                      <td>
                        <div className="h-4 w-full max-w-xs rounded-full bg-base-200">
                          <div
                            className="h-4 rounded-full bg-error"
                            style={{
                              width: `${(row.count / maxDeparture) * 100}%`,
                            }}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                  {noDeparture > 0 && (
                    <tr className="text-base-content/50">
                      <td className="italic">Not set</td>
                      <td className="text-right font-mono">{noDeparture}</td>
                      <td />
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-base-300 border-t-2 font-semibold">
                    <td>Total</td>
                    <td className="text-right font-mono">{total}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Build Week Arrivals */}
      {buildDates.length > 0 && (
        <div className="card border bg-base-100">
          <div className="card-body">
            <h2 className="card-title">Build Week Arrivals</h2>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="text-right">Members</th>
                    <th>Distribution</th>
                  </tr>
                </thead>
                <tbody>
                  {buildDates.map((row) => (
                    <tr key={row.date}>
                      <td className="font-medium">{formatDate(row.date)}</td>
                      <td className="text-right font-mono">{row.count}</td>
                      <td>
                        <div className="h-4 w-full max-w-xs rounded-full bg-base-200">
                          <div
                            className="h-4 rounded-full bg-warning"
                            style={{
                              width: `${(row.count / maxBuild) * 100}%`,
                            }}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-base-300 border-t-2 font-semibold">
                    <td>Total (build week)</td>
                    <td className="text-right font-mono">{buildDates.reduce((s, d) => s + d.count, 0)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
