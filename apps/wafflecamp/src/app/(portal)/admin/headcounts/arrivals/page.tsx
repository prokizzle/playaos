import Link from "next/link";

import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { logError } from "@/lib/errors/logger";
import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { getHeadcountYear, hasUnknownTravelDates, summarizeMissingTravelDates } from "@/lib/queries/travel-dates";
import { createServiceClient } from "@/lib/supabase/server";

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
  redirectToPlayaosPortal("/admin/headcounts/arrivals");
  const supabase = createServiceClient();
  const currentYear = getHeadcountYear();

  // Attending only. Without this filter the distributions and the Total row
  // include people who answered not_attending or never answered, so nothing on
  // the page reconciles with daily_headcount.
  const { data: campYears, error: campYearsError } = await supabase
    .from("member_camp_years")
    .select("user_id, arrival_date, departure_date, build_arrival_date")
    .eq("year", currentYear)
    .eq("attendance_response", "attending");

  // Bail rather than render a full page of zeros that reads as "nobody has
  // given dates yet" when the truth is that the query never ran.
  if (campYearsError) {
    logError(campYearsError, { action: "ArrivalsHeadcountPage.campYears" });
    return (
      <div className="space-y-4">
        <Link href="/admin/headcounts" className="btn btn-ghost btn-sm gap-2">
          <ArrowLeft className="h-4 w-4" />
          Headcounts
        </Link>
        <div role="alert" className="alert alert-error">
          <span>Failed to load arrival and departure data. Please try again.</span>
        </div>
      </div>
    );
  }

  const campYearUserIds = campYears?.map((cy) => cy.user_id) ?? [];
  const campYearMap = new Map(campYears?.map((cy) => [cy.user_id, cy]) ?? []);

  // Get profile names for attending members
  const { data: profiles } =
    campYearUserIds.length > 0
      ? await supabase.from("profiles").select("id, name").in("role", ["member", "admin"]).in("id", campYearUserIds)
      : { data: [] };

  const allMembers = (profiles ?? [])
    .map((p) => {
      const cy = campYearMap.get(p.id);
      return {
        id: p.id,
        name: p.name,
        arrival_date: cy?.arrival_date ?? null,
        departure_date: cy?.departure_date ?? null,
        build_arrival_date: cy?.build_arrival_date ?? null,
      };
    })
    .sort((a, b) => (a.arrival_date ?? "").localeCompare(b.arrival_date ?? ""));
  const total = allMembers.length;

  // The single figure that reconciles with daily_headcount.unknown_dates. The
  // per-column "Not set" rows below cannot: unknown_dates is the OR of the two
  // conditions, so adding them double-counts anyone missing both.
  //
  // summarizeMissingTravelDates reports `total` as the length of what it is
  // given, so it must be handed the missing-dates roster — not every attendee.
  const missingDates = summarizeMissingTravelDates(
    allMembers.filter(hasUnknownTravelDates).map((m) => ({
      id: m.id,
      email: "",
      first_name: null,
      name: m.name,
      arrival_date: m.arrival_date,
      departure_date: m.departure_date,
    })),
  );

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

      <PageHeader
        title="Arrivals & Departures"
        subtitle={`When ${total} attending ${total === 1 ? "member is" : "members are"} arriving and leaving`}
      />

      {missingDates.total > 0 && (
        <div role="alert" className="alert alert-warning alert-soft">
          <span>
            {missingDates.total} of these {total} are missing at least one date — {missingDates.missingArrival} no
            arrival, {missingDates.missingDeparture} no departure, {missingDates.missingBoth} neither. Each table below
            counts only the date it charts, so someone who gave just one of the two still appears on one bar and under
            &ldquo;Not set&rdquo; in the other.{" "}
            <Link href="/admin/logistics/unsure-dates" className="link">
              Chase travel dates
            </Link>
          </span>
        </div>
      )}

      {/* Arrival Dates */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Arrival Dates</h2>
          {arrivalDates.length === 0 ? (
            <p className="py-4 text-center text-base-content/60 text-sm">
              No arrival dates set yet — members' arrival dates will appear here once they RSVP.
            </p>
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
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Departure Dates</h2>
          {departureDates.length === 0 ? (
            <p className="py-4 text-center text-base-content/60 text-sm">
              No departure dates set yet — members' departure dates will appear here once they RSVP.
            </p>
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
        <div className="card bg-base-100 shadow">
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
