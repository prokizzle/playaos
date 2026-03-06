import Link from "next/link";
import { notFound } from "next/navigation";

import { ArrowLeft, Moon, Sun, Sunrise, UtensilsCrossed } from "lucide-react";

import { and, eq, inArray, lte, or, isNull } from "drizzle-orm";
import { gte } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { dailyHeadcount, memberCampYears, profiles } from "@/lib/drizzle/schema/schema";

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

export default async function HeadcountDetailPage({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;

  // Validate date format
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    notFound();
  }

  const currentYear = new Date().getFullYear();

  // Get camp year travel data for attending members
  const campYears = await db
    .select({
      userId: memberCampYears.userId,
      arrivalDate: memberCampYears.arrivalDate,
      departureDate: memberCampYears.departureDate,
      isBuildWeek: memberCampYears.isBuildWeek,
      isStrike: memberCampYears.isStrike,
    })
    .from(memberCampYears)
    .where(
      and(
        eq(memberCampYears.year, currentYear),
        or(isNull(memberCampYears.arrivalDate), lte(memberCampYears.arrivalDate, date)),
        or(isNull(memberCampYears.departureDate), gte(memberCampYears.departureDate, date)),
      ),
    );

  const campYearUserIds = campYears.map((cy) => cy.userId);
  const campYearMap = new Map(campYears.map((cy) => [cy.userId, cy]));

  // Get profiles for these members
  const memberProfiles =
    campYearUserIds.length > 0
      ? await db
          .select({
            id: profiles.id,
            name: profiles.name,
            dietaryRestrictions: profiles.dietaryRestrictions,
          })
          .from(profiles)
          .where(
            and(
              inArray(profiles.role, ["member", "admin", "super_admin"]),
              inArray(profiles.id, campYearUserIds),
            ),
          )
          .orderBy(profiles.name)
      : [];

  const presentMembers = memberProfiles.map((p) => {
    const cy = campYearMap.get(p.id);
    return {
      id: p.id,
      name: p.name,
      dietaryRestrictions: p.dietaryRestrictions,
      arrivalDate: cy?.arrivalDate ?? null,
      departureDate: cy?.departureDate ?? null,
      isBuildWeek: cy?.isBuildWeek ?? null,
      isStrike: cy?.isStrike ?? null,
    };
  });

  // Get aggregate headcount from the view for this date
  const dailyDataRows = await db.select().from(dailyHeadcount).where(eq(dailyHeadcount.dateValue, date));
  const dailyData = dailyDataRows[0] ?? null;

  // Dietary breakdown from members present
  const dietaryCounts = {
    vegan: presentMembers.filter((m) => m.dietaryRestrictions?.includes("vegan")).length,
    vegetarian: presentMembers.filter((m) => m.dietaryRestrictions?.includes("vegetarian")).length,
    gluten_free: presentMembers.filter(
      (m) => m.dietaryRestrictions?.includes("gluten_free") || m.dietaryRestrictions?.includes("gluten-free"),
    ).length,
    dairy_free: presentMembers.filter(
      (m) => m.dietaryRestrictions?.includes("dairy_free") || m.dietaryRestrictions?.includes("dairy-free"),
    ).length,
    nut_allergy: presentMembers.filter(
      (m) => m.dietaryRestrictions?.includes("nut_allergy") || m.dietaryRestrictions?.includes("nut-allergy"),
    ).length,
    shellfish: presentMembers.filter((m) => m.dietaryRestrictions?.includes("shellfish")).length,
    egg_allergy: presentMembers.filter((m) => m.dietaryRestrictions?.includes("egg_allergy")).length,
  };

  // Members with any dietary restriction
  const membersWithRestrictions = presentMembers.filter(
    (m) => m.dietaryRestrictions && m.dietaryRestrictions.length > 0 && !m.dietaryRestrictions.includes("none"),
  );

  return (
    <div className="space-y-6">
      <Link href="/admin/headcounts" className="btn btn-ghost btn-sm gap-2">
        <ArrowLeft className="h-4 w-4" />
        Back to Headcounts
      </Link>

      <div>
        <h1 className="font-bold text-3xl">{formatDate(date)}</h1>
        <p className="text-base-content/60">
          {presentMembers.length} {presentMembers.length === 1 ? "member" : "members"} present
        </p>
      </div>

      {/* Meal cards */}
      <section className="card border bg-base-100">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <UtensilsCrossed className="h-5 w-5" />
            Meals
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-lg border p-4">
              <div className="flex items-center gap-2 text-base-content/60 text-sm">
                <Sunrise className="h-4 w-4" />
                <span>Breakfast</span>
              </div>
              <p className="mt-1 font-mono font-semibold text-2xl">
                {dailyData?.totalPresent ?? presentMembers.length}
              </p>
            </div>
            <div className="rounded-lg border p-4">
              <div className="flex items-center gap-2 text-base-content/60 text-sm">
                <Sun className="h-4 w-4" />
                <span>Lunch</span>
              </div>
              <p className="mt-1 font-mono font-semibold text-2xl">
                {dailyData?.totalPresent ?? presentMembers.length}
              </p>
            </div>
            <div className="rounded-lg border p-4">
              <div className="flex items-center gap-2 text-base-content/60 text-sm">
                <Moon className="h-4 w-4" />
                <span>Dinner</span>
              </div>
              <p className="mt-1 font-mono font-semibold text-2xl">
                {dailyData?.totalPresent ?? presentMembers.length}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Dietary summary */}
      <section className="card border bg-base-100">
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
            {membersWithRestrictions.length === 0 && (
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
                            {m.dietaryRestrictions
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

      {/* All members present */}
      <section className="card border bg-base-100">
        <div className="card-body">
          <h2 className="card-title">All Members Present ({presentMembers.length})</h2>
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
                      {m.arrivalDate
                        ? new Date(`${m.arrivalDate}T12:00:00`).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                          })
                        : "—"}
                    </td>
                    <td className="text-sm">
                      {m.departureDate
                        ? new Date(`${m.departureDate}T12:00:00`).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                          })
                        : "—"}
                    </td>
                    <td>
                      <div className="flex gap-1">
                        {m.isBuildWeek && <span className="badge badge-warning badge-sm">Build</span>}
                        {m.isStrike && <span className="badge badge-info badge-sm">Strike</span>}
                      </div>
                    </td>
                  </tr>
                ))}
                {presentMembers.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-center text-base-content/50">
                      No members present on this date
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
