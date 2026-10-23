import Link from "next/link";

import { Calendar, CalendarX, Home, Shirt, Truck, Users, Utensils, Wrench } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { getShelterSlotLimitStatus, isShelterType } from "@/lib/settings/shelter-slot-limits";

import { saveShelterSlotLimits } from "./actions";
import { ShelterSlotLimitsEditor } from "./shelter-slot-limits-editor";

export default async function LogisticsPage() {
  const domains = await requirePlayaosAdmin();
  const settings = await domains.campSettings.admin();
  const { buildWeek, strikeCrew, unsureDateCount, dailyHeadcount, rvAmperage, shelterTypes, tshirtSizes } =
    await domains.logistics.getDashboard({ year: settings.year });
  const slotLimits = settings.slotLimits;

  return (
    <div className="space-y-6">
      <PageHeader title="Logistics Dashboard" subtitle="Headcounts and logistics queries for planning" />

      {/* Summary Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex items-center gap-2 text-primary">
              <Wrench className="h-5 w-5" />
              <h3 className="font-semibold">Build Week (SAPs)</h3>
            </div>
            <p className="font-bold text-3xl">{buildWeek?.sap_count ?? 0}</p>
            <p className="text-base-content/60 text-sm">{buildWeek?.confirmed_build_week ?? 0} confirmed</p>
          </div>
        </div>

        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex items-center gap-2 text-primary">
              <Truck className="h-5 w-5" />
              <h3 className="font-semibold">Strike Crew</h3>
            </div>
            <p className="font-bold text-3xl">{strikeCrew?.strike_crew_count ?? 0}</p>
            <p className="text-base-content/60 text-sm">Available for strike</p>
          </div>
        </div>

        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex items-center gap-2 text-primary">
              <Home className="h-5 w-5" />
              <h3 className="font-semibold">Shelters</h3>
            </div>
            <p className="font-bold text-3xl">
              {shelterTypes?.reduce((sum, s) => sum + (s.shelter_count ?? 0), 0) ?? 0}
            </p>
            <p className="text-base-content/60 text-sm">
              {shelterTypes?.reduce((sum, s) => sum + (s.current_occupants ?? 0), 0) ?? 0} people housed
            </p>
          </div>
        </div>

        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex items-center gap-2 text-primary">
              <Users className="h-5 w-5" />
              <h3 className="font-semibold">Peak Attendance</h3>
            </div>
            <p className="font-bold text-3xl">
              {Math.max(...(dailyHeadcount?.map((d) => d.total_present ?? 0) ?? [0]))}
            </p>
            <p className="text-base-content/60 text-sm">Max daily headcount</p>
          </div>
        </div>

        <Link
          href="/admin/logistics/unsure-dates"
          className="card bg-base-100 shadow transition-shadow hover:shadow-md"
        >
          <div className="card-body">
            <div className="flex items-center gap-2 text-warning">
              <CalendarX className="h-5 w-5" />
              <h3 className="font-semibold">Unsure Dates</h3>
            </div>
            {/* An unreadable count shows as "—", never as a reassuring 0. */}
            <p className="font-bold text-3xl">{unsureDateCount ?? "—"}</p>
            <p className="text-base-content/60 text-sm">
              {unsureDateCount === undefined
                ? "Count unavailable"
                : unsureDateCount === 0
                  ? "Everyone attending has given both dates"
                  : "Attending members owe travel dates"}
            </p>
          </div>
        </Link>
      </div>

      <ShelterSlotLimitsEditor initialLimits={slotLimits} actions={{ saveShelterSlotLimits }} />

      {/* Daily Headcount Table */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <div className="mb-4 flex items-center gap-2">
            <Calendar className="h-5 w-5 text-primary" />
            <h2 className="font-semibold text-lg">Daily Census & Dietary Breakdown</h2>
          </div>
          {/* Two totals, deliberately. Confirmed is attending members with known travel
              dates; planned adds those who are attending but haven't given dates yet,
              spread along the known arrival/departure curve. The dietary columns are
              scaled to planned, so showing confirmed alone would let a dietary count
              exceed the total sitting next to it. */}
          <p className="mb-4 text-base-content/60 text-sm">
            Confirmed counts members with travel dates. Planned adds attendees who haven&apos;t given dates yet — the
            dietary columns follow Planned.
          </p>
          <div className="overflow-x-auto">
            <table className="table-sm table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="text-right">Confirmed</th>
                  <th className="text-right">Planned</th>
                  <th className="hidden text-right sm:table-cell">Vegan</th>
                  <th className="hidden text-right sm:table-cell">Vegetarian</th>
                  <th className="hidden text-right md:table-cell">GF</th>
                  <th className="hidden text-right md:table-cell">Dairy-Free</th>
                  <th className="hidden text-right md:table-cell">Nut Allergy</th>
                </tr>
              </thead>
              <tbody>
                {dailyHeadcount?.map((day) => (
                  <tr key={day.date_value ?? ""}>
                    <td>
                      <div>
                        {day.date_value
                          ? new Date(day.date_value).toLocaleDateString("en-US", {
                              weekday: "short",
                              month: "short",
                              day: "numeric",
                            })
                          : "N/A"}
                      </div>
                      {/* Dietary summary on mobile */}
                      <div className="text-base-content/50 text-xs sm:hidden">
                        {[
                          day.vegans ? `${day.vegans} vegan` : null,
                          day.vegetarians ? `${day.vegetarians} veg` : null,
                          day.gluten_free ? `${day.gluten_free} GF` : null,
                          day.dairy_free ? `${day.dairy_free} DF` : null,
                          day.nut_allergies ? `${day.nut_allergies} nut` : null,
                        ]
                          .filter(Boolean)
                          .join(", ") || "No dietary"}
                      </div>
                    </td>
                    <td className="text-right font-medium">{day.total_present}</td>
                    <td className="text-right font-medium">{day.projected_present ?? day.total_present}</td>
                    <td className="hidden text-right sm:table-cell">{day.vegans}</td>
                    <td className="hidden text-right sm:table-cell">{day.vegetarians}</td>
                    <td className="hidden text-right md:table-cell">{day.gluten_free}</td>
                    <td className="hidden text-right md:table-cell">{day.dairy_free}</td>
                    <td className="hidden text-right md:table-cell">{day.nut_allergies}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* RV Amperage */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="mb-4 flex items-center gap-2">
              <Truck className="h-5 w-5 text-primary" />
              <h2 className="font-semibold text-lg">RV Amperage Totals</h2>
            </div>
            <div className="space-y-3">
              {rvAmperage?.map((rv) => (
                <div key={rv.amperage} className="flex items-center justify-between rounded-lg bg-base-200 p-3">
                  <div>
                    <span className="font-medium">{rv.amperage}</span>
                    <span className="ml-2 text-base-content/60 text-sm">({rv.total_length_ft ?? 0} ft total)</span>
                  </div>
                  <span className="badge badge-primary">{rv.rv_count} RVs</span>
                </div>
              ))}
              {(!rvAmperage || rvAmperage.length === 0) && <p className="text-base-content/60">No RVs registered</p>}
            </div>
          </div>
        </div>

        {/* Shelter Types */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="mb-4 flex items-center gap-2">
              <Home className="h-5 w-5 text-primary" />
              <h2 className="font-semibold text-lg">Shelter Distribution</h2>
            </div>
            <div className="space-y-3">
              {shelterTypes?.map((shelter) => {
                const st = shelter.shelter_type;
                const maxSlots = st && isShelterType(st) ? slotLimits[st] : undefined;
                const unitCount = shelter.shelter_count ?? 0;
                const occupants = shelter.current_occupants ?? 0;
                const capacity = shelter.total_capacity ?? 0;
                const limitStatus = getShelterSlotLimitStatus(unitCount, maxSlots);
                return (
                  <div
                    key={shelter.shelter_type}
                    className={`card ${
                      limitStatus === "over"
                        ? "border border-error/30 bg-error/10"
                        : limitStatus === "at" || limitStatus === "near"
                          ? "border border-warning/30 bg-warning/10"
                          : "bg-base-200 shadow"
                    }`}
                  >
                    <div className="card-body flex-row items-center justify-between p-3">
                      <div>
                        <span className="font-medium capitalize">{shelter.shelter_type?.replace("_", " ")}</span>
                        <span className="ml-2 text-base-content/60 text-sm">
                          {occupants}/{capacity} people
                          {maxSlots !== undefined && (
                            <span className="text-base-content/50">
                              {" "}
                              · {unitCount}/{maxSlots} units (cap)
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {(limitStatus === "near" || limitStatus === "at" || limitStatus === "over") && (
                          <span
                            className={`badge badge-sm whitespace-nowrap ${limitStatus === "over" ? "badge-error" : "badge-warning"}`}
                          >
                            {limitStatus === "near"
                              ? "Near slot limit"
                              : limitStatus === "at"
                                ? "At slot limit"
                                : "Over slot limit"}
                          </span>
                        )}
                        <span className="badge badge-secondary" title="Shelter units assigned">
                          {unitCount}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
              {(!shelterTypes || shelterTypes.length === 0) && (
                <p className="text-base-content/60 text-sm">No shelters registered yet</p>
              )}
            </div>
          </div>
        </div>

        {/* T-Shirt Sizes */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="mb-4 flex items-center gap-2">
              <Shirt className="h-5 w-5 text-primary" />
              <h2 className="font-semibold text-lg">T-Shirt Order</h2>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {tshirtSizes?.map((size) => (
                <div key={size.size} className="flex items-center justify-between rounded bg-base-200 p-2">
                  <span className="font-medium">{size.size}</span>
                  <span className="badge">{size.count}</span>
                </div>
              ))}
              {(!tshirtSizes || tshirtSizes.length === 0) && (
                <p className="col-span-2 text-base-content/60">No sizes recorded</p>
              )}
            </div>
          </div>
        </div>

        {/* Meal Planning Summary */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="mb-4 flex items-center gap-2">
              <Utensils className="h-5 w-5 text-primary" />
              <h2 className="font-semibold text-lg">Dietary Summary</h2>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between">
                <span>Peak Vegans:</span>
                <span className="font-medium">{Math.max(...(dailyHeadcount?.map((d) => d.vegans ?? 0) ?? [0]))}</span>
              </div>
              <div className="flex justify-between">
                <span>Peak Vegetarians:</span>
                <span className="font-medium">
                  {Math.max(...(dailyHeadcount?.map((d) => d.vegetarians ?? 0) ?? [0]))}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Peak Gluten-Free:</span>
                <span className="font-medium">
                  {Math.max(...(dailyHeadcount?.map((d) => d.gluten_free ?? 0) ?? [0]))}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Peak Dairy-Free:</span>
                <span className="font-medium">
                  {Math.max(...(dailyHeadcount?.map((d) => d.dairy_free ?? 0) ?? [0]))}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Nut Allergies:</span>
                <span className="font-medium">
                  {Math.max(...(dailyHeadcount?.map((d) => d.nut_allergies ?? 0) ?? [0]))}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
