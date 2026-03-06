import Link from "next/link";

import { Calendar, Hammer, Moon, Shirt, Sunrise, Users } from "lucide-react";
import type { Metadata } from "next";

import { db } from "@/lib/drizzle";
import {
  buildWeekHeadcount,
  dailyHeadcount,
  strikeCrewHeadcount,
  tshirtSizeTotals,
} from "@/lib/drizzle/schema/schema";

import { MealsSection } from "./meals-section";

export const metadata: Metadata = {
  title: "Headcounts | Admin",
  description: "Meals, build week, event week, and strike headcounts",
};

// Event phase date bounds (used for filtering; views use their own logic)
const EVENT_START = "2025-08-25";
const EVENT_END = "2025-09-01";

function formatDate(dateStr: string): string {
  const date = new Date(`${dateStr}T12:00:00`);
  return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

export default async function HeadcountsPage() {
  const [dailyRows, buildWeekRows, strikeRows, tshirtRows] = await Promise.all([
    db.select().from(dailyHeadcount).orderBy(dailyHeadcount.dateValue),
    db.select().from(buildWeekHeadcount),
    db.select().from(strikeCrewHeadcount),
    db.select().from(tshirtSizeTotals),
  ]);

  const dailyHeadcountData = dailyRows;
  const buildWeek = buildWeekRows[0] ?? null;
  const strikeCrew = strikeRows[0] ?? null;
  const tshirtSizes = tshirtRows;
  const totalShirts = tshirtSizes.reduce((sum, r) => sum + (r.count ?? 0), 0);

  const eventDays =
    dailyHeadcountData.filter(
      (d) => d.dateValue && d.dateValue >= EVENT_START && d.dateValue <= EVENT_END,
    ) ?? [];

  const peakCount = eventDays.length > 0 ? Math.max(...eventDays.map((d) => d.totalPresent ?? 0)) : null;
  const peakDay = peakCount != null ? eventDays.find((d) => (d.totalPresent ?? 0) === peakCount) : null;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-bold text-3xl">Headcounts</h1>
        <p className="text-base-content/60">Meals, build week, event week, and strike</p>
      </div>

      {/* Meals (with day selector) */}
      <section className="card border bg-base-100">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <Sunrise className="h-5 w-5" />
            Meals
          </h2>
          <p className="text-base-content/60 text-sm">Headcount and dietary breakdown by selected day</p>
          <MealsSection days={dailyHeadcountData} />
        </div>
      </section>

      {/* Build week */}
      <section className="card border bg-base-100">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <Hammer className="h-5 w-5" />
            Build Week
          </h2>
          <p className="text-base-content/60 text-sm">Early arrival / SAP headcount</p>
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
        </div>
      </section>

      {/* Event week daily census */}
      <section className="card border bg-base-100">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <Calendar className="h-5 w-5" />
            Event Week
          </h2>
          <p className="text-base-content/60 text-sm">
            Daily census {formatDate(EVENT_START)} – {formatDate(EVENT_END)}
          </p>
          {peakCount != null && peakDay?.dateValue && (
            <div className="rounded-lg border border-primary/20 bg-primary/5 p-4">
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
                {eventDays
                  .slice()
                  .sort((a, b) => (a.dateValue ?? "").localeCompare(b.dateValue ?? ""))
                  .map((d) => (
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
        </div>
      </section>

      {/* Strike */}
      <section className="card border bg-base-100">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <Moon className="h-5 w-5" />
            Strike
          </h2>
          <p className="text-base-content/60 text-sm">Strike crew headcount (staying after event or marked strike)</p>
          <div className="rounded-lg border bg-info/5 p-4">
            <div className="flex items-center gap-2 text-base-content/60 text-sm">
              <Users className="h-4 w-4" />
              <span>Strike crew count</span>
            </div>
            <p className="mt-1 font-mono font-semibold text-2xl">{strikeCrew?.strikeCrewCount ?? 0}</p>
          </div>
        </div>
      </section>

      {/* T-Shirts */}
      <section className="card border bg-base-100">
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
