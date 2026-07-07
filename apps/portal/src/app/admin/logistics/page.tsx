import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import {
  buildWeekHeadcount,
  dailyHeadcount,
  memberCampYears,
  profiles,
  rvAmperageTotals,
  sapAllocations,
  sapAssignments,
  sapDayAllocations,
  shelterTypeDistribution,
  strikeCrewHeadcount,
  tshirtSizeTotals,
} from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { Card, StatCard } from "@playaos/ui-kit";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import { CalendarX, Home, KeyRound, Ticket, Truck, Users, Wrench } from "lucide-react";

export default async function LogisticsPage() {
  // V2: admin entry-gate (was requireOrgContext).
  const { orgId } = await requireAdminContext();

  // V3: derive year from camp's active year, not server clock.
  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-3xl">Logistics Dashboard</h1>
        <Card>
          <p className="text-base-content/60">No active camp year — set one in Bookkeeping to enable logistics.</p>
        </Card>
      </div>
    );
  }
  const currentYear = activeYear.year;

  // Several of these views (dailyHeadcount / buildWeekHeadcount /
  // strikeCrewHeadcount / tshirtSizeTotals) are defined against
  // EXTRACT(year FROM CURRENT_DATE) in the DB schema, so they only
  // return rows for the server's calendar year. Guard against mixing
  // year contexts when active year != server year.
  const serverYear = new Date().getFullYear();
  const viewsMatchActiveYear = currentYear === serverYear;

  const [
    dailyRows,
    rvAmpRows,
    shelterTypeRows,
    buildWeekRows,
    strikeRows,
    tshirtRows,
    unsureDateResult,
    sapAllocResult,
    sapAssignedResult,
    ticketGapResult,
    sapDayResult,
  ] = await Promise.all([
    viewsMatchActiveYear
      ? dbAdmin.select().from(dailyHeadcount).where(eq(dailyHeadcount.orgId, orgId)).orderBy(dailyHeadcount.dateValue)
      : Promise.resolve([]),
    dbAdmin.select().from(rvAmperageTotals).where(eq(rvAmperageTotals.orgId, orgId)),
    dbAdmin.select().from(shelterTypeDistribution).where(eq(shelterTypeDistribution.orgId, orgId)),
    viewsMatchActiveYear
      ? dbAdmin.select().from(buildWeekHeadcount).where(eq(buildWeekHeadcount.orgId, orgId))
      : Promise.resolve([]),
    viewsMatchActiveYear
      ? dbAdmin.select().from(strikeCrewHeadcount).where(eq(strikeCrewHeadcount.orgId, orgId))
      : Promise.resolve([]),
    viewsMatchActiveYear
      ? dbAdmin.select().from(tshirtSizeTotals).where(eq(tshirtSizeTotals.orgId, orgId))
      : Promise.resolve([]),
    // Badge count joins profiles + filters by `status === 'active'` so it
    // matches the unsure-dates page contract (`getUnsureDateMembers` filters
    // the same way). Without the join the badge over-counts non-active
    // members with incomplete dates.
    dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(memberCampYears)
      .innerJoin(profiles, and(eq(memberCampYears.userId, profiles.id), eq(profiles.orgId, orgId)))
      .where(
        and(
          eq(memberCampYears.orgId, orgId),
          eq(memberCampYears.year, currentYear),
          eq(profiles.status, "active"),
          or(isNull(memberCampYears.arrivalDate), isNull(memberCampYears.departureDate)),
        ),
      ),
    // Real SAP (Setup Access Pass) allocation + assignment counts for the
    // active year. These are concrete tables keyed by (orgId, year), so —
    // unlike the CURRENT_DATE-defined views above — they need no
    // viewsMatchActiveYear guard.
    dbAdmin
      .select({ totalAllocated: sapAllocations.totalAllocated })
      .from(sapAllocations)
      .where(and(eq(sapAllocations.orgId, orgId), eq(sapAllocations.year, currentYear)))
      .limit(1),
    dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(sapAssignments)
      .where(and(eq(sapAssignments.orgId, orgId), eq(sapAssignments.year, currentYear))),
    // Ticket gap: members still needing a ticket (need_ticket OR unset).
    // Mirrors the gap query on the tickets admin page.
    dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(memberCampYears)
      .innerJoin(profiles, and(eq(memberCampYears.userId, profiles.id), eq(profiles.orgId, orgId)))
      .where(
        and(
          eq(memberCampYears.orgId, orgId),
          eq(memberCampYears.year, currentYear),
          or(eq(memberCampYears.ticketStatus, "need_ticket"), isNull(memberCampYears.ticketStatus)),
        ),
      ),
    // SAP day-level distribution: when a camp uses per-day SAP slots, the true
    // allocated total is the sum of those slots (mirrors /admin/sap), not the
    // single sap_allocations.total_allocated value.
    dbAdmin
      .select({
        dayCount: sql<number>`count(*)::int`,
        totalSlots: sql<number>`coalesce(sum(${sapDayAllocations.slotsAvailable}), 0)::int`,
      })
      .from(sapDayAllocations)
      .where(and(eq(sapDayAllocations.orgId, orgId), eq(sapDayAllocations.year, currentYear))),
  ]);

  const dailyHeadcountData = dailyRows;
  const rvAmperage = rvAmpRows;
  const shelterTypes = shelterTypeRows;
  const buildWeek = buildWeekRows[0] ?? null;
  const strikeCrew = strikeRows[0] ?? null;
  const tshirtSizes = tshirtRows;
  const unsureDateCount = unsureDateResult[0]?.count ?? 0;
  // Mirror /admin/sap: when day-level allocations exist, the allocated total is
  // the sum of their slots; otherwise fall back to the single total_allocated.
  const sapDay = sapDayResult[0];
  const hasDayAllocations = (sapDay?.dayCount ?? 0) > 0;
  const sapAllocated = hasDayAllocations ? (sapDay?.totalSlots ?? 0) : (sapAllocResult[0]?.totalAllocated ?? 0);
  const sapAssigned = sapAssignedResult[0]?.count ?? 0;
  const sapRemaining = Math.max(sapAllocated - sapAssigned, 0);
  const ticketGapCount = ticketGapResult[0]?.count ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Logistics Dashboard</h1>
        <p className="text-base-content/60">Headcounts and logistics queries for planning</p>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
        <StatCard
          icon={Wrench}
          label="Build Week"
          value={String(buildWeek?.sapCount ?? 0)}
          sub={`${buildWeek?.confirmedBuildWeek ?? 0} confirmed`}
        />
        <Link href="/admin/sap" className="block transition-transform hover:-translate-y-0.5">
          <StatCard
            icon={KeyRound}
            label="SAPs"
            value={`${sapAssigned} / ${sapAllocated}`}
            sub={`${sapRemaining} remaining`}
            variant="info"
          />
        </Link>
        <StatCard
          icon={Truck}
          label="Strike Crew"
          value={String(strikeCrew?.strikeCrewCount ?? 0)}
          sub="Available for strike"
        />
        <StatCard
          icon={Home}
          label="Shelters"
          value={String(shelterTypes.reduce((sum, s) => sum + (s.shelterCount ?? 0), 0))}
          sub={`${shelterTypes.reduce((sum, s) => sum + (s.currentOccupants ?? 0), 0)} people housed`}
          variant="success"
        />
        <StatCard
          icon={Users}
          label="Peak Attendance"
          value={String(
            Math.max(
              ...(dailyHeadcountData.map((d) => d.totalPresent ?? 0).length > 0
                ? dailyHeadcountData.map((d) => d.totalPresent ?? 0)
                : [0]),
            ),
          )}
          sub="Max daily headcount"
          variant="info"
        />
        <Link href="/admin/logistics/unsure-dates" className="block transition-transform hover:-translate-y-0.5">
          <StatCard
            icon={CalendarX}
            label="Unsure Dates"
            value={String(unsureDateCount)}
            sub="Members need to confirm travel"
            variant="warning"
          />
        </Link>
        <Link href="/admin/tickets" className="block transition-transform hover:-translate-y-0.5">
          <StatCard
            icon={Ticket}
            label="Ticket Gap"
            value={String(ticketGapCount)}
            sub="Members still need a ticket"
            variant="warning"
          />
        </Link>
      </div>

      {/* Daily Headcount Table */}
      <Card title="Daily Census & Dietary Breakdown" noPadding>
        <div className="overflow-x-auto">
          <table className="table-sm table">
            <thead>
              <tr>
                <th>Date</th>
                <th className="text-right">Total</th>
                <th className="hidden text-right sm:table-cell">Vegan</th>
                <th className="hidden text-right sm:table-cell">Vegetarian</th>
                <th className="hidden text-right sm:table-cell">GF</th>
                <th className="hidden text-right sm:table-cell">Dairy-Free</th>
                <th className="hidden text-right sm:table-cell">Nut Allergy</th>
                <th className="text-right sm:hidden">Dietary</th>
              </tr>
            </thead>
            <tbody>
              {dailyHeadcountData.map((day) => (
                <tr key={day.dateValue ?? ""}>
                  <td>
                    {day.dateValue
                      ? new Date(day.dateValue).toLocaleDateString("en-US", {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                        })
                      : "N/A"}
                  </td>
                  <td className="text-right font-medium">{day.totalPresent}</td>
                  <td className="hidden text-right sm:table-cell">{day.vegans}</td>
                  <td className="hidden text-right sm:table-cell">{day.vegetarians}</td>
                  <td className="hidden text-right sm:table-cell">{day.glutenFree}</td>
                  <td className="hidden text-right sm:table-cell">{day.dairyFree}</td>
                  <td className="hidden text-right sm:table-cell">{day.nutAllergies}</td>
                  <td className="text-right sm:hidden">
                    {(() => {
                      // Single source for the abbreviation + full label of each
                      // dietary count, so the visible (abbreviated) and the
                      // screen-reader (full) strings can't drift apart.
                      const dietary = [
                        { abbr: "V", label: "Vegan", count: day.vegans },
                        { abbr: "Veg", label: "Vegetarian", count: day.vegetarians },
                        { abbr: "GF", label: "Gluten-Free", count: day.glutenFree },
                        { abbr: "DF", label: "Dairy-Free", count: day.dairyFree },
                        { abbr: "NA", label: "Nut Allergy", count: day.nutAllergies },
                      ];
                      return (
                        <>
                          <span className="text-base-content/60 text-xs" aria-hidden="true">
                            {dietary.map((d) => `${d.abbr}:${d.count}`).join(" ")}
                          </span>
                          <span className="sr-only">{dietary.map((d) => `${d.label} ${d.count}`).join(", ")}</span>
                        </>
                      );
                    })()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* RV Amperage */}
        <Card title="RV Amperage Totals">
          <div className="space-y-3">
            {rvAmperage.map((rv) => (
              <div key={rv.amperage} className="flex items-center justify-between rounded-lg bg-base-200 p-3">
                <div>
                  <span className="font-medium">{rv.amperage}</span>
                  <span className="ml-2 text-base-content/60 text-sm">({rv.totalLengthFt ?? 0} ft total)</span>
                </div>
                <span className="badge badge-primary">{rv.rvCount} RVs</span>
              </div>
            ))}
            {rvAmperage.length === 0 && <p className="text-base-content/60">No RVs registered</p>}
          </div>
        </Card>

        {/* Shelter Types */}
        <Card title="Shelter Distribution">
          <div className="space-y-3">
            {shelterTypes.map((shelter) => (
              <div key={shelter.shelterType} className="flex items-center justify-between rounded-lg bg-base-200 p-3">
                <div>
                  <span className="font-medium capitalize">{shelter.shelterType?.replace("_", " ")}</span>
                  <span className="ml-2 text-base-content/60 text-sm">
                    ({shelter.currentOccupants ?? 0}/{shelter.totalCapacity ?? 0} capacity)
                  </span>
                </div>
                <span className="badge badge-secondary">{shelter.shelterCount}</span>
              </div>
            ))}
            {shelterTypes.length === 0 && <p className="text-base-content/60">No shelters registered</p>}
          </div>
        </Card>

        {/* T-Shirt Sizes */}
        <Card title="T-Shirt Order">
          <div className="grid grid-cols-2 gap-2">
            {tshirtSizes.map((size) => (
              <div key={size.size} className="flex items-center justify-between rounded bg-base-200 p-2">
                <span className="font-medium">{size.size}</span>
                <span className="badge">{size.count}</span>
              </div>
            ))}
            {tshirtSizes.length === 0 && <p className="col-span-2 text-base-content/60">No sizes recorded</p>}
          </div>
        </Card>

        {/* Meal Planning Summary */}
        <Card title="Dietary Summary">
          <div className="space-y-2">
            <div className="flex justify-between">
              <span>Peak Vegans:</span>
              <span className="font-medium">
                {Math.max(
                  ...(dailyHeadcountData.map((d) => d.vegans ?? 0).length > 0
                    ? dailyHeadcountData.map((d) => d.vegans ?? 0)
                    : [0]),
                )}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Peak Vegetarians:</span>
              <span className="font-medium">
                {Math.max(
                  ...(dailyHeadcountData.map((d) => d.vegetarians ?? 0).length > 0
                    ? dailyHeadcountData.map((d) => d.vegetarians ?? 0)
                    : [0]),
                )}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Peak Gluten-Free:</span>
              <span className="font-medium">
                {Math.max(
                  ...(dailyHeadcountData.map((d) => d.glutenFree ?? 0).length > 0
                    ? dailyHeadcountData.map((d) => d.glutenFree ?? 0)
                    : [0]),
                )}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Peak Dairy-Free:</span>
              <span className="font-medium">
                {Math.max(
                  ...(dailyHeadcountData.map((d) => d.dairyFree ?? 0).length > 0
                    ? dailyHeadcountData.map((d) => d.dairyFree ?? 0)
                    : [0]),
                )}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Nut Allergies:</span>
              <span className="font-medium">
                {Math.max(
                  ...(dailyHeadcountData.map((d) => d.nutAllergies ?? 0).length > 0
                    ? dailyHeadcountData.map((d) => d.nutAllergies ?? 0)
                    : [0]),
                )}
              </span>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
