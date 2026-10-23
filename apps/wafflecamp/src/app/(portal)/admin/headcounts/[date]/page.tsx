import Link from "next/link";
import { notFound } from "next/navigation";

import { ArrowLeft, CalendarX, Moon, Sun, Sunrise, UtensilsCrossed } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { logError } from "@/lib/errors/logger";
import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { getHeadcountYear, hasUnknownTravelDates, isPresentOnDate, type TravelDates } from "@/lib/queries/travel-dates";
import { createServiceClient } from "@/lib/supabase/server";

function formatDate(dateStr: string): string {
  const date = new Date(`${dateStr}T12:00:00`);
  return date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

export async function generateMetadata({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  return {
    title: `Headcount – ${formatDate(date)} | Admin`,
  };
}

function HeadcountDetailError({ message }: { message: string }) {
  return (
    <div className="space-y-4">
      <Link href="/admin/headcounts" className="btn btn-ghost btn-sm gap-2">
        <ArrowLeft className="h-4 w-4" />
        Back to Headcounts
      </Link>
      <div role="alert" className="alert alert-error">
        <span>{message}</span>
      </div>
    </div>
  );
}

export default async function HeadcountDetailPage({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  redirectToPlayaosPortal(`/admin/headcounts/${encodeURIComponent(date)}`);

  // Validate date format
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    notFound();
  }

  const supabase = createServiceClient();
  const currentYear = getHeadcountYear();

  // Every attendee for the year, split in JS rather than in the query.
  //
  // The previous version chained two .or() calls, which PostgREST ANDs into
  //   (arrival IS NULL OR arrival <= d) AND (departure IS NULL OR departure >= d)
  // — a predicate every date-less row satisfies on every date of camp. That put
  // the entire unknown-dates population into "members present" on all 18 days,
  // including the shoulder days where only a handful are actually confirmed.
  const { data: campYears, error: campYearsError } = await supabase
    .from("member_camp_years")
    .select("user_id, arrival_date, departure_date, is_build_week, is_strike")
    .eq("year", currentYear)
    .eq("attendance_response", "attending");

  // Bail rather than render "0 confirmed present / no unknown dates" for a day
  // whose roster simply never loaded.
  if (campYearsError) {
    logError(campYearsError, { action: "HeadcountDetailPage.campYears" });
    return <HeadcountDetailError message="Failed to load the roster for this date. Please try again." />;
  }

  const attendees = campYears ?? [];
  // Present means the day falls inside a known stay — the same test the
  // daily_headcount view applies for total_present.
  const presentToday = (dates: TravelDates) => isPresentOnDate(dates, date);

  const relevant = attendees.filter((cy) => presentToday(cy) || hasUnknownTravelDates(cy));
  const campYearUserIds = relevant.map((cy) => cy.user_id);
  const campYearMap = new Map(relevant.map((cy) => [cy.user_id, cy]));

  // Get profiles for these members
  const { data: profiles, error: profilesError } =
    campYearUserIds.length > 0
      ? await supabase
          .from("profiles")
          .select("id, name, dietary_restrictions, other_allergies")
          .in("role", ["member", "admin"])
          .in("id", campYearUserIds)
          .order("name")
      : { data: [], error: null };

  if (profilesError) {
    logError(profilesError, { action: "HeadcountDetailPage.profiles" });
    return <HeadcountDetailError message="Failed to load member profiles. Please try again." />;
  }

  const rosterRows = (profiles ?? []).map((p) => {
    const cy = campYearMap.get(p.id);
    return {
      id: p.id,
      // profiles.name is generated from first/last name but is nullable in the
      // schema; an empty link label is worse than an explicit placeholder.
      name: p.name ?? "Unknown",
      dietary_restrictions: p.dietary_restrictions,
      other_allergies: p.other_allergies,
      arrival_date: cy?.arrival_date ?? null,
      departure_date: cy?.departure_date ?? null,
      is_build_week: cy?.is_build_week ?? null,
      is_strike: cy?.is_strike ?? null,
    };
  });

  const presentMembers = rosterRows.filter(presentToday);
  // Attending, but nobody can say whether they are here today. They are counted
  // in the plates figure via projected_present, not in the present roster.
  const unknownDateMembers = rosterRows.filter(hasUnknownTravelDates);

  // Get aggregate headcount from the view for this date
  const { data: dailyData } = await supabase.from("daily_headcount").select("*").eq("date_value", date).single();

  // Roster-derived counts, kept only as a fallback for dates the view does not publish
  // (outside the generated series). Its matching is literal, so it misses the title-cased
  // and space-separated variants that normalize_dietary_restrictions() handles.
  const rosterDietaryCounts = {
    vegan: presentMembers.filter((m) => m.dietary_restrictions?.includes("vegan")).length,
    vegetarian: presentMembers.filter((m) => m.dietary_restrictions?.includes("vegetarian")).length,
    gluten_free: presentMembers.filter(
      (m) => m.dietary_restrictions?.includes("gluten_free") || m.dietary_restrictions?.includes("gluten-free"),
    ).length,
    dairy_free: presentMembers.filter(
      (m) => m.dietary_restrictions?.includes("dairy_free") || m.dietary_restrictions?.includes("dairy-free"),
    ).length,
    nut_allergy: presentMembers.filter(
      (m) => m.dietary_restrictions?.includes("nut_allergy") || m.dietary_restrictions?.includes("nut-allergy"),
    ).length,
    shellfish: presentMembers.filter((m) => m.dietary_restrictions?.includes("shellfish")).length,
    egg_allergy: presentMembers.filter((m) => m.dietary_restrictions?.includes("egg_allergy")).length,
    wheat_allergy: presentMembers.filter((m) => m.dietary_restrictions?.includes("wheat_allergy")).length,
    other: presentMembers.filter((m) => (m.other_allergies ?? "").trim().length > 0).length,
  };

  // Prefer the view. It normalizes legacy label variants, and it scales every dietary
  // bucket to the same projected population the meal cards below count, so a badge can no
  // longer exceed the number above it. The roster covers only confirmed-present members,
  // so deriving badges from it would undercount against the projected plates.
  const dietaryCounts = {
    vegan: dailyData?.vegans ?? rosterDietaryCounts.vegan,
    vegetarian: dailyData?.vegetarians ?? rosterDietaryCounts.vegetarian,
    gluten_free: dailyData?.gluten_free ?? rosterDietaryCounts.gluten_free,
    dairy_free: dailyData?.dairy_free ?? rosterDietaryCounts.dairy_free,
    nut_allergy: dailyData?.nut_allergies ?? rosterDietaryCounts.nut_allergy,
    shellfish: dailyData?.shellfish_allergies ?? rosterDietaryCounts.shellfish,
    egg_allergy: dailyData?.egg_allergies ?? rosterDietaryCounts.egg_allergy,
    wheat_allergy: dailyData?.wheat_allergies ?? rosterDietaryCounts.wheat_allergy,
    other: dailyData?.other_restrictions ?? rosterDietaryCounts.other,
  };

  // The badges above render from dietaryCounts, so the empty state has to be decided by
  // the same numbers. Keying it off the roster instead let the page show badges and
  // "No dietary restrictions recorded" at the same time.
  const hasDietaryCounts = Object.values(dietaryCounts).some((count) => count > 0);

  // Plates for the day, matching every other food surface. The view only publishes
  // dates inside the generated build-through-strike series; outside it there is no
  // projection to fall back on, only the confirmed roster.
  const isProjected = dailyData?.projected_present != null;
  const plates = dailyData?.projected_present ?? dailyData?.total_present ?? presentMembers.length;

  // Members with any dietary restriction
  const membersWithRestrictions = presentMembers.filter(
    (m) => m.dietary_restrictions && m.dietary_restrictions.length > 0 && !m.dietary_restrictions.includes("none"),
  );

  return (
    <div className="space-y-6">
      <Link href="/admin/headcounts" className="btn btn-ghost btn-sm gap-2">
        <ArrowLeft className="h-4 w-4" />
        Back to Headcounts
      </Link>

      <PageHeader
        title={formatDate(date)}
        subtitle={`${presentMembers.length} confirmed present · ${plates} planned for meals`}
      />

      {/* Meal cards */}
      <section className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <UtensilsCrossed className="h-5 w-5" />
            Meals
          </h2>
          <p className="text-base-content/60 text-sm">
            {isProjected
              ? `Plates follow the planned figure — ${presentMembers.length} confirmed present plus the date-less attendees distributed along the known arrival and departure curve.`
              : `This date is outside the published headcount range, so plates fall back to the ${presentMembers.length} confirmed present. Date-less attendees are not included.`}
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-lg border p-4">
              <div className="flex items-center gap-2 text-base-content/60 text-sm">
                <Sunrise className="h-4 w-4" />
                <span>Breakfast</span>
              </div>
              <p className="mt-1 font-mono font-semibold text-2xl">{plates}</p>
            </div>
            <div className="rounded-lg border p-4">
              <div className="flex items-center gap-2 text-base-content/60 text-sm">
                <Sun className="h-4 w-4" />
                <span>Lunch</span>
              </div>
              <p className="mt-1 font-mono font-semibold text-2xl">{plates}</p>
            </div>
            <div className="rounded-lg border p-4">
              <div className="flex items-center gap-2 text-base-content/60 text-sm">
                <Moon className="h-4 w-4" />
                <span>Dinner</span>
              </div>
              <p className="mt-1 font-mono font-semibold text-2xl">{plates}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Dietary summary */}
      <section className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Dietary Restrictions</h2>
          <div className="flex flex-wrap gap-2">
            {dietaryCounts.vegan > 0 && <span className="badge badge-success">{dietaryCounts.vegan} vegan</span>}
            {dietaryCounts.vegetarian > 0 && (
              <span className="badge badge-info">{dietaryCounts.vegetarian} vegetarian</span>
            )}
            {dietaryCounts.gluten_free > 0 && (
              <span className="badge badge-warning">{dietaryCounts.gluten_free} gluten-free</span>
            )}
            {dietaryCounts.dairy_free > 0 && (
              <span className="badge badge-ghost">{dietaryCounts.dairy_free} dairy-free</span>
            )}
            {dietaryCounts.nut_allergy > 0 && (
              <span className="badge badge-error">{dietaryCounts.nut_allergy} nut allergy</span>
            )}
            {dietaryCounts.shellfish > 0 && (
              <span className="badge badge-error">{dietaryCounts.shellfish} shellfish</span>
            )}
            {dietaryCounts.egg_allergy > 0 && (
              <span className="badge badge-warning">{dietaryCounts.egg_allergy} egg allergy</span>
            )}
            {dietaryCounts.wheat_allergy > 0 && (
              <span className="badge badge-warning">{dietaryCounts.wheat_allergy} wheat allergy</span>
            )}
            {dietaryCounts.other > 0 && (
              <span className="badge badge-outline">{dietaryCounts.other} other (see roster)</span>
            )}
            {!hasDietaryCounts && (
              <span className="text-base-content/50 text-sm">No dietary restrictions recorded</span>
            )}
          </div>

          {membersWithRestrictions.length > 0 && (
            <div className="mt-4">
              <h3 className="mb-2 font-medium text-sm">Members with dietary needs</h3>
              <div className="overflow-x-auto">
                <table className="table-sm table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Restrictions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {membersWithRestrictions.map((m) => (
                      <tr key={m.id}>
                        <td className="font-medium">{m.name}</td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            {m.dietary_restrictions
                              ?.filter((r) => r !== "none")
                              .map((r) => (
                                <span key={r} className="badge badge-sm badge-outline">
                                  {r.replace(/_/g, " ").replace(/-/g, " ")}
                                </span>
                              ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Confirmed present — attending, with a known stay covering this date */}
      <section className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Confirmed Present ({presentMembers.length})</h2>
          <p className="text-base-content/60 text-sm">
            Attending members whose arrival and departure dates both cover this day.
          </p>
          <div className="overflow-x-auto">
            <table className="table-sm table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Arrival</th>
                  <th>Departure</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {presentMembers.map((m) => (
                  <tr key={m.id}>
                    <td className="font-medium">
                      <Link href={`/admin/members/${m.id}`} className="link">
                        {m.name}
                      </Link>
                    </td>
                    <td className="text-sm">
                      {m.arrival_date
                        ? new Date(`${m.arrival_date}T12:00:00`).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                          })
                        : "—"}
                    </td>
                    <td className="text-sm">
                      {m.departure_date
                        ? new Date(`${m.departure_date}T12:00:00`).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                          })
                        : "—"}
                    </td>
                    <td>
                      <div className="flex gap-1">
                        {m.is_build_week && <span className="badge badge-warning badge-sm">Build</span>}
                        {m.is_strike && <span className="badge badge-info badge-sm">Strike</span>}
                      </div>
                    </td>
                  </tr>
                ))}
                {presentMembers.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-center text-base-content/50">
                      No members confirmed present on this date
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Attending, but no usable travel dates — the gap behind the plates figure */}
      {unknownDateMembers.length > 0 && (
        <section className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="card-title flex items-center gap-2">
                  <CalendarX className="h-5 w-5" />
                  Travel Dates Unknown ({unknownDateMembers.length})
                </h2>
                <p className="text-base-content/60 text-sm">
                  Attending this year but missing a date, so nobody can say whether they are here today.{" "}
                  {isProjected
                    ? "Counted in the planned plates above, not in the present roster."
                    : "Not counted in the plates above, because this date is outside the published headcount range."}
                </p>
              </div>
              <Link href="/admin/logistics/unsure-dates" className="btn btn-ghost btn-sm">
                Chase dates
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="table-sm table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Arrival</th>
                    <th>Departure</th>
                  </tr>
                </thead>
                <tbody>
                  {unknownDateMembers.map((m) => (
                    <tr key={m.id}>
                      <td className="font-medium">
                        <Link href={`/admin/members/${m.id}`} className="link">
                          {m.name}
                        </Link>
                      </td>
                      <td className="text-sm">
                        {m.arrival_date ? (
                          new Date(`${m.arrival_date}T12:00:00`).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                          })
                        ) : (
                          <span className="badge badge-warning badge-sm">Not set</span>
                        )}
                      </td>
                      <td className="text-sm">
                        {m.departure_date ? (
                          new Date(`${m.departure_date}T12:00:00`).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                          })
                        ) : (
                          <span className="badge badge-warning badge-sm">Not set</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
