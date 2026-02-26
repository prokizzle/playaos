import Link from "next/link";

import { Calendar, CalendarX, Home, Shirt, Truck, Users, Utensils, Wrench } from "lucide-react";

import { createServiceClient } from "@/lib/supabase/server";

export default async function LogisticsPage() {
  const supabase = createServiceClient();

  // Fetch all logistics data in parallel
  const [
    { data: dailyHeadcount },
    { data: rvAmperage },
    { data: shelterTypes },
    { data: buildWeek },
    { data: strikeCrew },
    { data: tshirtSizes },
    { count: unsureDateCount },
  ] = await Promise.all([
    supabase.from("daily_headcount").select("*").order("date_value"),
    supabase.from("rv_amperage_totals").select("*"),
    supabase.from("shelter_type_distribution").select("*"),
    supabase.from("build_week_headcount").select("*").single(),
    supabase.from("strike_crew_headcount").select("*").single(),
    supabase.from("tshirt_size_totals").select("*"),
    supabase
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("status", "active")
      .or("arrival_date.is.null,departure_date.is.null"),
  ]);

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
            <p className="font-bold text-3xl">{buildWeek?.sap_count ?? 0}</p>
            <p className="text-base-content/60 text-sm">{buildWeek?.confirmed_build_week ?? 0} confirmed</p>
          </div>
        </div>

        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="flex items-center gap-2 text-primary">
              <Truck className="h-5 w-5" />
              <h3 className="font-semibold">Strike Crew</h3>
            </div>
            <p className="font-bold text-3xl">{strikeCrew?.strike_crew_count ?? 0}</p>
            <p className="text-base-content/60 text-sm">Available for strike</p>
          </div>
        </div>

        <div className="card border border-base-300 bg-base-100 shadow-sm">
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

        <div className="card border border-base-300 bg-base-100 shadow-sm">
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
          className="card border border-base-300 bg-base-100 shadow-sm transition-shadow hover:shadow-md"
        >
          <div className="card-body">
            <div className="flex items-center gap-2 text-warning">
              <CalendarX className="h-5 w-5" />
              <h3 className="font-semibold">Unsure Dates</h3>
            </div>
            <p className="font-bold text-3xl">{unsureDateCount ?? 0}</p>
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
                {dailyHeadcount?.map((day) => (
                  <tr key={day.date_value ?? ""}>
                    <td>
                      {day.date_value
                        ? new Date(day.date_value).toLocaleDateString("en-US", {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                          })
                        : "N/A"}
                    </td>
                    <td className="text-right font-medium">{day.total_present}</td>
                    <td className="text-right">{day.vegans}</td>
                    <td className="text-right">{day.vegetarians}</td>
                    <td className="text-right">{day.gluten_free}</td>
                    <td className="text-right">{day.dairy_free}</td>
                    <td className="text-right">{day.nut_allergies}</td>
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
        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="mb-4 flex items-center gap-2">
              <Home className="h-5 w-5 text-primary" />
              <h2 className="font-semibold text-lg">Shelter Distribution</h2>
            </div>
            <div className="space-y-3">
              {shelterTypes?.map((shelter) => (
                <div
                  key={shelter.shelter_type}
                  className="flex items-center justify-between rounded-lg bg-base-200 p-3"
                >
                  <div>
                    <span className="font-medium capitalize">{shelter.shelter_type?.replace("_", " ")}</span>
                    <span className="ml-2 text-base-content/60 text-sm">
                      ({shelter.current_occupants ?? 0}/{shelter.total_capacity ?? 0} capacity)
                    </span>
                  </div>
                  <span className="badge badge-secondary">{shelter.shelter_count}</span>
                </div>
              ))}
              {(!shelterTypes || shelterTypes.length === 0) && (
                <p className="text-base-content/60">No shelters registered</p>
              )}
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
        <div className="card border border-base-300 bg-base-100 shadow-sm">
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
