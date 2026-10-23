import Link from "next/link";

import { Calendar, CalendarX, Hammer, Moon, Shirt, Sunrise, Users } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { logError } from "@/lib/errors/logger";
import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { getEventPhaseDates } from "@/lib/queries/event-phases";
import {
  getHeadcountYear,
  listAttendeesMissingTravelDates,
  summarizeMissingTravelDates,
} from "@/lib/queries/travel-dates";
import { createServiceClient } from "@/lib/supabase/server";
import { formatShortDate } from "@/lib/utils/date-format";

import { MealsSection } from "./meals-section";

export const metadata: Metadata = {
  title: "Headcounts | Admin",
  description: "Meals, build week, event week, and strike headcounts",
};

export default async function HeadcountsPage() {
  redirectToPlayaosPortal("/admin/headcounts");
  const supabase = createServiceClient();
  const phases = await getEventPhaseDates(supabase);
  if (!phases) {
    return (
      <div className="py-12 text-center text-base-content/60">
        Event dates have not been configured for this year yet. Headcount data will be available once burn week dates
        are set.
      </div>
    );
  }

  const [dailyRes, buildWeekRes, strikeRes, tshirtRes, missingDates] = await Promise.all([
    supabase.from("daily_headcount").select("*").order("date_value"),
    supabase.from("build_week_headcount").select("*").single(),
    supabase.from("strike_crew_headcount").select("*").single(),
    supabase.from("tshirt_size_totals").select("*"),
    listAttendeesMissingTravelDates(supabase, getHeadcountYear()),
  ]);

  if (missingDates.error) {
    logError(missingDates.error, { action: "HeadcountsPage.missingTravelDates" });
  }
  const missingDatesSummary = missingDates.members ? summarizeMissingTravelDates(missingDates.members) : null;

  const dailyHeadcount = dailyRes.data ?? [];
  const buildWeek = buildWeekRes.data;
  const strikeCrew = strikeRes.data;
  const tshirtSizes = tshirtRes.data ?? [];
  const totalShirts = tshirtSizes.reduce((sum, r) => sum + (r.count ?? 0), 0);

  const eventDays =
    dailyHeadcount.filter(
      (d) => d.date_value && d.date_value >= phases.burnWeek.start && d.date_value <= phases.burnWeek.end,
    ) ?? [];

  const peakCount = eventDays.length > 0 ? Math.max(...eventDays.map((d) => d.total_present ?? 0)) : null;
  const peakDay = peakCount != null ? eventDays.find((d) => (d.total_present ?? 0) === peakCount) : null;

  return (
    <div className="space-y-6">
      <PageHeader title="Headcounts" subtitle="Meals, build week, event week, and strike" />
      <section className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <Sunrise className="h-5 w-5" />
            Meals
          </h2>
          <p className="text-base-content/60 text-sm">Headcount and dietary breakdown by selected day</p>
          <MealsSection days={dailyHeadcount} />
        </div>
      </section>
      <section className="card bg-base-100 shadow">
        <div className="card-body">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="card-title flex items-center gap-2">
                <Hammer className="h-5 w-5" />
                Build Week
              </h2>
              <p className="text-base-content/60 text-sm">Early arrival / SAP headcount</p>
            </div>
            <Link href="/admin/headcounts/build-week" className="btn btn-ghost btn-sm">
              View roster
            </Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Link
              href="/admin/headcounts/build-week"
              className="rounded-lg border bg-warning/5 p-4 transition-colors hover:bg-warning/10"
            >
              <div className="text-base-content/60 text-sm">SAP count</div>
              <p className="font-mono font-semibold text-2xl">{buildWeek?.sap_count ?? 0}</p>
            </Link>
            <Link
              href="/admin/headcounts/build-week"
              className="rounded-lg border bg-warning/5 p-4 transition-colors hover:bg-warning/10"
            >
              <div className="text-base-content/60 text-sm">Confirmed build week</div>
              <p className="font-mono font-semibold text-2xl">{buildWeek?.confirmed_build_week ?? 0}</p>
            </Link>
            <Link
              href="/admin/headcounts/build-week"
              className="rounded-lg border bg-warning/5 p-4 transition-colors hover:bg-warning/10"
            >
              <div className="text-base-content/60 text-sm">With build arrival date</div>
              <p className="font-mono font-semibold text-2xl">{buildWeek?.has_build_arrival ?? 0}</p>
            </Link>
          </div>
        </div>
      </section>
      <section className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <Calendar className="h-5 w-5" />
            Event Week
          </h2>
          <p className="text-base-content/60 text-sm">
            Daily census {formatShortDate(phases.burnWeek.start)} – {formatShortDate(phases.burnWeek.end)}
          </p>
          {peakCount != null && peakDay?.date_value && (
            <div className="rounded-lg border border-primary/20 bg-primary/5 p-4">
              <div className="text-base-content/60 text-sm">Peak headcount</div>
              <p className="font-mono font-semibold text-2xl">
                {peakCount} on {formatShortDate(peakDay.date_value)}
              </p>
            </div>
          )}
          {/* Two columns, deliberately. Confirmed is attendees with known travel
              dates; planned adds the date-less attendees spread along the known
              arrival/departure curve, and is what food quantities are built on. */}
          <div className="overflow-x-auto">
            <table className="table-sm table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="text-right">Confirmed</th>
                  <th className="text-right">Planned</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {eventDays
                  .slice()
                  .sort((a, b) => (a.date_value ?? "").localeCompare(b.date_value ?? ""))
                  .map((d) => (
                    <tr key={d.date_value} className="hover">
                      <td className="font-medium">
                        <Link href={`/admin/headcounts/${d.date_value}`} className="link">
                          {formatShortDate(d.date_value ?? "")}
                        </Link>
                      </td>
                      <td className="text-right font-mono">{d.total_present ?? 0}</td>
                      <td className="text-right font-mono">{d.projected_present ?? d.total_present ?? 0}</td>
                      <td className="text-right">
                        <Link href={`/admin/headcounts/${d.date_value}`} className="btn btn-ghost btn-xs">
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
        </div>
      </section>
      <section className="card bg-base-100 shadow">
        <div className="card-body">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="card-title flex items-center gap-2">
                <CalendarX className="h-5 w-5" />
                Missing Travel Dates
              </h2>
              <p className="text-base-content/60 text-sm">
                Members attending this year who haven&apos;t given both dates — the gap between Confirmed and Planned
              </p>
            </div>
            <Link href="/admin/logistics/unsure-dates" className="btn btn-ghost btn-sm">
              View roster
            </Link>
          </div>
          {missingDatesSummary === null ? (
            <p className="text-base-content/60 text-sm">Count unavailable — the roster query failed.</p>
          ) : missingDatesSummary.total === 0 ? (
            <p className="text-base-content/60 text-sm">Everyone attending this year has given both travel dates.</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-3">
              <Link
                href="/admin/logistics/unsure-dates"
                className="rounded-lg border border-warning/30 bg-warning/10 p-4 transition-colors hover:bg-warning/20"
              >
                <div className="text-base-content/60 text-sm">Missing either date</div>
                <p className="font-mono font-semibold text-2xl">{missingDatesSummary.total}</p>
              </Link>
              <Link
                href="/admin/logistics/unsure-dates"
                className="rounded-lg border bg-warning/5 p-4 transition-colors hover:bg-warning/10"
              >
                <div className="text-base-content/60 text-sm">No arrival date</div>
                <p className="font-mono font-semibold text-2xl">{missingDatesSummary.missingArrival}</p>
              </Link>
              <Link
                href="/admin/logistics/unsure-dates"
                className="rounded-lg border bg-warning/5 p-4 transition-colors hover:bg-warning/10"
              >
                <div className="text-base-content/60 text-sm">No departure date</div>
                <p className="font-mono font-semibold text-2xl">{missingDatesSummary.missingDeparture}</p>
              </Link>
            </div>
          )}
        </div>
      </section>
      <section className="card bg-base-100 shadow">
        <div className="card-body">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="card-title flex items-center gap-2">
                <Moon className="h-5 w-5" />
                Strike
              </h2>
              <p className="text-base-content/60 text-sm">
                Strike crew headcount (staying after event or marked strike)
              </p>
            </div>
            <Link href="/admin/headcounts/strike" className="btn btn-ghost btn-sm">
              View roster
            </Link>
          </div>
          <Link
            href="/admin/headcounts/strike"
            className="block rounded-lg border bg-info/5 p-4 transition-colors hover:bg-info/10"
          >
            <div className="flex items-center gap-2 text-base-content/60 text-sm">
              <Users className="h-4 w-4" />
              <span>Strike crew count</span>
            </div>
            <p className="mt-1 font-mono font-semibold text-2xl">{strikeCrew?.strike_crew_count ?? 0}</p>
          </Link>
        </div>
      </section>
      <section className="card bg-base-100 shadow">
        <div className="card-body">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="card-title flex items-center gap-2">
                <Shirt className="h-5 w-5" />
                T-Shirts
              </h2>
              <p className="text-base-content/60 text-sm">Size breakdown for swag ordering</p>
            </div>
            <Link href="/admin/headcounts/tshirts" className="btn btn-ghost btn-sm">
              View details
            </Link>
          </div>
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
        </div>
      </section>
    </div>
  );
}
