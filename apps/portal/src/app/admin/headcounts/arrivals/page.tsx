import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { listHeadcountEventRoster } from "@playa-os/portal-data/queries/event-logistics";
import { Button, Card } from "@playaos/ui-kit";
import { and, eq, inArray } from "drizzle-orm";
import { ArrowLeft, CalendarDays } from "lucide-react";
import type { Metadata } from "next";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { getRequestEventScope } from "@/lib/request-event-scope";

import { headcountScopeQuery } from "../headcount-scope";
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

interface ArrivalMember {
  id: string;
  name: string | null;
  arrival_date: string | null;
  departure_date: string | null;
  build_arrival_date: string | null;
}

/** Annual path (no event for the year): attending member_camp_years rows for the scope's year. */
async function loadAnnualArrivals(orgId: string, year: number): Promise<ArrivalMember[]> {
  const campYears = await dbAdmin
    .select({
      userId: memberCampYears.userId,
      arrivalDate: memberCampYears.arrivalDate,
      departureDate: memberCampYears.departureDate,
      buildArrivalDate: memberCampYears.buildArrivalDate,
    })
    .from(memberCampYears)
    .where(
      and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
        eq(memberCampYears.attendanceResponse, "attending"),
      ),
    );

  const campYearUserIds = campYears.map((cy) => cy.userId);
  const campYearMap = new Map(campYears.map((cy) => [cy.userId, cy]));

  const profilesData =
    campYearUserIds.length > 0
      ? await dbAdmin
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

  return profilesData.map((p) => {
    const cy = campYearMap.get(p.id);
    return {
      id: p.id,
      name: p.name,
      arrival_date: cy?.arrivalDate ?? null,
      departure_date: cy?.departureDate ?? null,
      build_arrival_date: cy?.buildArrivalDate ?? null,
    };
  });
}

/**
 * Event path: confirmed + attending participants of the event. There is no role filter (the annual
 * path keeps member/admin/super_admin), so these totals match the hub's event projections.
 */
async function loadEventArrivals(orgId: string, eventId: string): Promise<ArrivalMember[]> {
  const roster = await listHeadcountEventRoster(orgId, eventId);
  return roster.map((r) => ({
    id: r.id,
    name: r.name,
    arrival_date: r.arrivalDate,
    departure_date: r.departureDate,
    build_arrival_date: r.buildArrivalDate,
  }));
}

export default async function ArrivalsHeadcountPage() {
  const { orgId, profileId, role } = await requireAdminContext();
  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // requireAdminContext() admitted the caller, delegates included: that is the gate result.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <h1 className="flex items-center gap-2 font-bold text-3xl">
          <CalendarDays className="h-8 w-8" />
          Arrivals & Departures
        </h1>
        <AdminScopeUnavailable scope={scope} action="/admin/headcounts/arrivals" feature="arrival headcounts" />
      </div>
    );
  }

  const members =
    scope.kind === "event"
      ? await loadEventArrivals(orgId, scope.event.id)
      : await loadAnnualArrivals(orgId, scope.year);
  const allMembers = [...members].sort((a, b) => (a.arrival_date ?? "").localeCompare(b.arrival_date ?? ""));
  const scopeQuery = headcountScopeQuery(scope);
  const scopeLabel = scope.kind === "event" ? scope.event.name : String(scope.year);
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

  // Build arrival date distribution. Build Week section doesn't surface a
  // "Not set" row, so we skip counting members without a build_arrival_date.
  const buildCounts = new Map<string, number>();
  for (const m of allMembers) {
    if (m.build_arrival_date) {
      buildCounts.set(m.build_arrival_date, (buildCounts.get(m.build_arrival_date) ?? 0) + 1);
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
        <Button asChild variant="ghost" size="sm">
          <Link href={`/admin/headcounts${scopeQuery}`}>
            <ArrowLeft className="h-4 w-4" />
            Headcounts
          </Link>
        </Button>
      </div>

      <div>
        <h1 className="flex items-center gap-2 font-bold text-3xl">
          <CalendarDays className="h-8 w-8" />
          Arrivals & Departures
        </h1>
        <p className="text-base-content/60">
          When {total} confirmed members are arriving and leaving · {scopeLabel}
        </p>
      </div>

      {/* Arrival Dates */}
      <Card title="Arrival Dates" noPadding>
        {arrivalDates.length === 0 ? (
          <p className="px-6 py-4 text-center text-base-content/60">No arrival dates set yet.</p>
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
                      <Link href={`/admin/headcounts/${row.date}${scopeQuery}`} className="link">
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
      </Card>

      {/* Departure Dates */}
      <Card title="Departure Dates" noPadding>
        {departureDates.length === 0 ? (
          <p className="px-6 py-4 text-center text-base-content/60">No departure dates set yet.</p>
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
      </Card>

      {/* Build Week Arrivals */}
      {buildDates.length > 0 && (
        <Card title="Build Week Arrivals" noPadding>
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
        </Card>
      )}
    </div>
  );
}
