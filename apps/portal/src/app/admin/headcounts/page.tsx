import Link from "next/link";

import {
  getEventBuildWeekHeadcount,
  getEventDailyHeadcount,
  getEventStrikeCrewHeadcount,
  getEventTshirtSizeTotals,
} from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { buildWeekHeadcount, dailyHeadcount, strikeCrewHeadcount, tshirtSizeTotals } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getEventPhaseBounds } from "@playa-os/portal-data/queries/event-phase";
import { sortBySizeRank } from "@playa-os/portal-data/queries/shirt-size-rank";
import { Button, Card } from "@playaos/ui-kit";
import { and, eq, gte, lte } from "drizzle-orm";
import { Users } from "lucide-react";
import type { Metadata } from "next";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventScopeToken, getRequestEventScope, type RenderableEventScope } from "@/lib/request-event-scope";

import { headcountScopeQuery } from "./headcount-scope";
import { type DailyHeadcountRow, MealsSection } from "./meals-section";
export const metadata: Metadata = {
  title: "Headcounts | Admin",
  description: "Meals, build week, event week, and strike headcounts",
};

function formatDate(dateStr: string): string {
  const date = new Date(`${dateStr}T12:00:00`);
  return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

interface HeadcountsData {
  days: DailyHeadcountRow[];
  /** Inclusive event-week bounds for the daily census; null when the event has no dates. */
  eventWeek: { start: string; end: string } | null;
  buildWindowCount: number;
  confirmedBuildCrew: number;
  hasBuildArrival: number;
  strikeCrewCount: number;
  tshirtSizes: Array<{ size: string | null; count: number | null }>;
}

/**
 * Event path: the event projections, counting confirmed + attending participants with no role
 * filter (the legacy views counted camp-headcount roles only). Event week is the event's own dates.
 */
async function loadEventHeadcounts(
  orgId: string,
  scope: Extract<RenderableEventScope, { kind: "event" }>,
): Promise<HeadcountsData> {
  const eventId = scope.event.id;
  const [days, build, strike, tshirts] = await Promise.all([
    getEventDailyHeadcount(orgId, eventId),
    getEventBuildWeekHeadcount(orgId, eventId),
    getEventStrikeCrewHeadcount(orgId, eventId),
    getEventTshirtSizeTotals(orgId, eventId),
  ]);
  const { startDate, endDate } = scope.event;
  return {
    days,
    eventWeek: startDate && endDate ? { start: startDate, end: endDate } : null,
    buildWindowCount: build?.buildWindowCount ?? 0,
    confirmedBuildCrew: build?.confirmedBuildCrew ?? 0,
    hasBuildArrival: build?.hasBuildArrival ?? 0,
    strikeCrewCount: strike?.strikeCrewCount ?? 0,
    tshirtSizes: sortBySizeRank(tshirts),
  };
}

/** Annual path (no event for the year): the legacy member-year views, bounded by the scope's year. */
async function loadAnnualHeadcounts(orgId: string, year: number): Promise<HeadcountsData> {
  const [dailyRows, buildWeekRows, strikeRows, tshirtRows, eventPhase] = await Promise.all([
    dbAdmin
      .select()
      .from(dailyHeadcount)
      .where(
        and(
          eq(dailyHeadcount.orgId, orgId),
          gte(dailyHeadcount.dateValue, `${year}-01-01`),
          lte(dailyHeadcount.dateValue, `${year}-12-31`),
        ),
      )
      .orderBy(dailyHeadcount.dateValue),
    dbAdmin.select().from(buildWeekHeadcount).where(eq(buildWeekHeadcount.orgId, orgId)),
    dbAdmin.select().from(strikeCrewHeadcount).where(eq(strikeCrewHeadcount.orgId, orgId)),
    dbAdmin.select().from(tshirtSizeTotals).where(eq(tshirtSizeTotals.orgId, orgId)),
    getEventPhaseBounds(orgId, year),
  ]);
  const buildWeek = buildWeekRows[0] ?? null;
  return {
    days: dailyRows,
    eventWeek: { start: eventPhase.start, end: eventPhase.end },
    buildWindowCount: buildWeek?.sapCount ?? 0,
    confirmedBuildCrew: buildWeek?.confirmedBuildWeek ?? 0,
    hasBuildArrival: buildWeek?.hasBuildArrival ?? 0,
    strikeCrewCount: strikeRows[0]?.strikeCrewCount ?? 0,
    tshirtSizes: tshirtRows,
  };
}

export default async function HeadcountsPage() {
  const { orgId, profileId, role } = await requireAdminContext();
  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // requireAdminContext() above admitted the caller, delegates included: that is the gate result.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-8">
        <h1 className="font-bold text-3xl">Headcounts</h1>
        <AdminScopeUnavailable scope={scope} action="/admin/headcounts" feature="headcounts" />
      </div>
    );
  }

  const data =
    scope.kind === "event" ? await loadEventHeadcounts(orgId, scope) : await loadAnnualHeadcounts(orgId, scope.year);
  const scopeLabel = scope.kind === "event" ? scope.event.name : String(scope.year);
  const scopeQuery = headcountScopeQuery(scope);
  const { days, eventWeek, tshirtSizes } = data;
  const totalShirts = tshirtSizes.reduce((sum, r) => sum + (r.count ?? 0), 0);

  const eventDays = eventWeek
    ? days.filter((d) => d.dateValue && d.dateValue >= eventWeek.start && d.dateValue <= eventWeek.end)
    : days;

  const peakCount = eventDays.length > 0 ? Math.max(...eventDays.map((d) => d.totalPresent ?? 0)) : null;
  const peakDay = peakCount != null ? eventDays.find((d) => (d.totalPresent ?? 0) === peakCount) : null;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-bold text-3xl">Headcounts {scopeLabel}</h1>
        <p className="text-base-content/60">Meals, build week, event week, and strike</p>
      </div>

      {/* Meals (with day selector) */}
      <Card title="Meals">
        <p className="mb-4 text-base-content/60 text-sm">Headcount and dietary breakdown by selected day</p>
        <MealsSection key={eventScopeToken(scope)} days={days} />
      </Card>

      {/* Build week */}
      <Card title="Build Week">
        <p className="mb-4 text-base-content/60 text-sm">Early arrival / SAP headcount</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-lg border bg-warning/5 p-4">
            <div className="text-base-content/60 text-sm">SAP count</div>
            <p className="font-mono font-semibold text-2xl">{data.buildWindowCount}</p>
          </div>
          <div className="rounded-lg border bg-warning/5 p-4">
            <div className="text-base-content/60 text-sm">Confirmed build week</div>
            <p className="font-mono font-semibold text-2xl">{data.confirmedBuildCrew}</p>
          </div>
          <div className="rounded-lg border bg-warning/5 p-4">
            <div className="text-base-content/60 text-sm">With build arrival date</div>
            <p className="font-mono font-semibold text-2xl">{data.hasBuildArrival}</p>
          </div>
        </div>
      </Card>

      {/* Event week daily census */}
      <Card title="Event Week">
        <p className="mb-4 text-base-content/60 text-sm">
          {eventWeek ? `Daily census ${formatDate(eventWeek.start)} – ${formatDate(eventWeek.end)}` : "Daily census"}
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
              {/* eventDays inherits the date order of the daily headcount query. */}
              {eventDays.map((d) => (
                <tr key={d.dateValue} className="hover">
                  <td className="font-medium">
                    <Link href={`/admin/headcounts/${d.dateValue}${scopeQuery}`} className="link">
                      {formatDate(d.dateValue ?? "")}
                    </Link>
                  </td>
                  <td className="text-right font-mono">{d.totalPresent ?? 0}</td>
                  <td className="text-right">
                    <Button asChild variant="ghost" size="xs">
                      <Link href={`/admin/headcounts/${d.dateValue}${scopeQuery}`}>View</Link>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {eventDays.length === 0 && (
          <p className="text-base-content/60 text-sm">No daily headcount data for event week.</p>
        )}
      </Card>

      {/* Strike */}
      <Card title="Strike">
        <p className="mb-4 text-base-content/60 text-sm">
          Strike crew headcount (staying after event or marked strike)
        </p>
        <div className="rounded-lg border bg-info/5 p-4">
          <div className="flex items-center gap-2 text-base-content/60 text-sm">
            <Users className="h-4 w-4" />
            <span>Strike crew count</span>
          </div>
          <p className="mt-1 font-mono font-semibold text-2xl">{data.strikeCrewCount}</p>
        </div>
      </Card>

      {/* T-Shirts */}
      <Card
        title="T-Shirts"
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href={`/admin/headcounts/tshirts${scopeQuery}`}>View details</Link>
          </Button>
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
      </Card>
    </div>
  );
}
