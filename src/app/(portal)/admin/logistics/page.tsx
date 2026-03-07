import Link from "next/link";

import { and, eq, isNull, or, sql } from "drizzle-orm";
import { Calendar, CalendarX, Home, Shirt, Truck, Users, Utensils, Wrench } from "lucide-react";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import {
  buildWeekHeadcount,
  dailyHeadcount,
  memberCampYears,
  rvAmperageTotals,
  shelterTypeDistribution,
  strikeCrewHeadcount,
  tshirtSizeTotals,
} from "@/lib/drizzle/schema/schema";

export default async function LogisticsPage() {
  const { orgId } = await requireOrgContext();
  const currentYear = new Date().getFullYear();

  // Fetch all logistics data in parallel
  const [dailyRows, rvAmpRows, shelterTypeRows, buildWeekRows, strikeRows, tshirtRows, unsureDateResult] =
    await Promise.all([
      db.select().from(dailyHeadcount).orderBy(dailyHeadcount.dateValue),
      db.select().from(rvAmperageTotals),
      db.select().from(shelterTypeDistribution),
      db.select().from(buildWeekHeadcount),
      db.select().from(strikeCrewHeadcount),
      db.select().from(tshirtSizeTotals),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(memberCampYears)
        .where(
          and(
            eq(memberCampYears.orgId, orgId),
            eq(memberCampYears.year, currentYear),
            or(isNull(memberCampYears.arrivalDate), isNull(memberCampYears.departureDate)),
          ),
        ),
    ]);

  const dailyHeadcountData = dailyRows;
  const rvAmperage = rvAmpRows;
  const shelterTypes = shelterTypeRows;
  const buildWeek = buildWeekRows[0] ?? null;
  const strikeCrew = strikeRows[0] ?? null;
  const tshirtSizes = tshirtRows;
  const unsureDateCount = unsureDateResult[0]?.count ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Logistics Dashboard</h1>
        <p className="text-base-content/60">Headcounts and logistics queries for planning</p>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="flex items-center gap-2 text-primary">
              <Wrench className="h-5 w-5" />
              <h3 className="font-semibold">Build Week (SAPs)</h3>
            </div>
            <p className="font-bold text-3xl">{buildWeek?.sapCount ?? 0}</p>
            <p className="text-base-content/60 text-sm">{buildWeek?.confirmedBuildWeek ?? 0} confirmed</p>
          </div>
        </div>

        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="flex items-center gap-2 text-primary">
              <Truck className="h-5 w-5" />
              <h3 className="font-semibold">Strike Crew</h3>
            </div>
            <p className="font-bold text-3xl">{strikeCrew?.strikeCrewCount ?? 0}</p>
            <p className="text-base-content/60 text-sm">Available for strike</p>
          </div>
        </div>

        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="flex items-center gap-2 text-primary">
              <Home className="h-5 w-5" />
              <h3 className="font-semibold">Shelters</h3>
            </div>
            <p className="font-bold text-3xl">{shelterTypes.reduce((sum, s) => sum + (s.shelterCount ?? 0), 0)}</p>
            <p className="text-base-content/60 text-sm">
              {shelterTypes.reduce((sum, s) => sum + (s.currentOccupants ?? 0), 0)} people housed
            </p>
          </div>
        </div>

        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="flex items-center gap-2 text-primary">
              <Users className="h-5 w-5" />
              <h3 className="font-semibold">Peak Attendance</h3>
            </div>
            <p className="font-bold text-3xl">
              {Math.max(
                ...(dailyHeadcountData.map((d) => d.totalPresent ?? 0).length > 0
                  ? dailyHeadcountData.map((d) => d.totalPresent ?? 0)
                  : [0]),
              )}
            </p>
            <p className="text-base-content/60 text-sm">Max daily headcount</p>
          </div>
        </div>

        <Link
          href="/admin/logistics/unsure-dates"
          className="card border border-base-300 bg-base-100 shadow-sm transition-shadow hover:shadow-md"
        >
          <div className="card-body">
            <div className="flex items-center gap-2 text-warning">
              <CalendarX className="h-5 w-5" />
              <h3 className="font-semibold">Unsure Dates</h3>
            </div>
            <p className="font-bold text-3xl">{unsureDateCount}</p>
            <p className="text-base-content/60 text-sm">Members need to confirm travel</p>
          </div>
        </Link>
      </div>

      {/* Daily Headcount Table */}
      <div className="card border border-base-300 bg-base-100 shadow-sm">
        <div className="card-body">
          <div className="mb-4 flex items-center gap-2">
            <Calendar className="h-5 w-5 text-primary" />
            <h2 className="font-semibold text-lg">Daily Census & Dietary Breakdown</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="table-sm table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="text-right">Total</th>
                  <th className="text-right">Vegan</th>
                  <th className="text-right">Vegetarian</th>
                  <th className="text-right">GF</th>
                  <th className="text-right">Dairy-Free</th>
                  <th className="text-right">Nut Allergy</th>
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
                    <td className="text-right">{day.vegans}</td>
                    <td className="text-right">{day.vegetarians}</td>
                    <td className="text-right">{day.glutenFree}</td>
                    <td className="text-right">{day.dairyFree}</td>
                    <td className="text-right">{day.nutAllergies}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* RV Amperage */}
        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="mb-4 flex items-center gap-2">
              <Truck className="h-5 w-5 text-primary" />
              <h2 className="font-semibold text-lg">RV Amperage Totals</h2>
            </div>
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
          </div>
        </div>

        {/* Shelter Types */}
        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="mb-4 flex items-center gap-2">
              <Home className="h-5 w-5 text-primary" />
              <h2 className="font-semibold text-lg">Shelter Distribution</h2>
            </div>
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
          </div>
        </div>

        {/* T-Shirt Sizes */}
        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="mb-4 flex items-center gap-2">
              <Shirt className="h-5 w-5 text-primary" />
              <h2 className="font-semibold text-lg">T-Shirt Order</h2>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {tshirtSizes.map((size) => (
                <div key={size.size} className="flex items-center justify-between rounded bg-base-200 p-2">
                  <span className="font-medium">{size.size}</span>
                  <span className="badge">{size.count}</span>
                </div>
              ))}
              {tshirtSizes.length === 0 && <p className="col-span-2 text-base-content/60">No sizes recorded</p>}
            </div>
          </div>
        </div>

        {/* Meal Planning Summary */}
        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="mb-4 flex items-center gap-2">
              <Utensils className="h-5 w-5 text-primary" />
              <h2 className="font-semibold text-lg">Dietary Summary</h2>
            </div>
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
          </div>
        </div>
      </div>
    </div>
  );
}
