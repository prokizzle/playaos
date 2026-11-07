import Link from "next/link";
import { notFound } from "next/navigation";

import { getEventDailyHeadcount } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { dailyHeadcount, memberCampYears, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { listHeadcountEventRoster } from "@playa-os/portal-data/queries/event-logistics";
import { hasUnknownTravelDates, isPresentOnDate } from "@playa-os/portal-data/queries/travel-dates";
import { Button, Card } from "@playaos/ui-kit";
import { and, eq, inArray } from "drizzle-orm";
import { ArrowLeft, CalendarX, Moon, Sun, Sunrise } from "lucide-react";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { getRequestEventScope } from "@/lib/request-event-scope";

import { headcountScopeQuery } from "../headcount-scope";

function formatDate(dateStr: string): string {
  const date = new Date(`${dateStr}T12:00:00`);
  return date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export async function generateMetadata({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  // Skip formatting for invalid input so the browser tab doesn't render
  // "Invalid Date". Page body handles redirection via notFound().
  const title = DATE_PATTERN.test(date) ? `Headcount – ${formatDate(date)} | Admin` : "Headcount | Admin";
  return { title };
}

interface DateRosterRow {
  id: string;
  name: string;
  dietaryRestrictions: string[] | null;
  arrivalDate: string | null;
  departureDate: string | null;
  isBuildWeek: boolean | null;
  isStrike: boolean | null;
  datesUnknown: boolean;
}

interface DateHeadcount {
  roster: DateRosterRow[];
  /** The aggregate headcount for the date, when the projection has a row for it. */
  totalPresent: number | null;
}

/**
 * Event path: the event's confirmed + attending participants present on (or with unknown travel
 * dates around) the date. No role filter, unlike the annual path; dietary is COALESCE(event, profile).
 */
async function loadEventDate(orgId: string, eventId: string, date: string): Promise<DateHeadcount> {
  const [roster, days] = await Promise.all([
    listHeadcountEventRoster(orgId, eventId),
    getEventDailyHeadcount(orgId, eventId),
  ]);
  const rows = roster
    .filter((r) => isPresentOnDate(r, date) || hasUnknownTravelDates(r))
    .map((r) => ({
      id: r.id,
      name: r.name ?? "Unknown",
      dietaryRestrictions: r.dietaryRestrictions,
      arrivalDate: r.arrivalDate,
      departureDate: r.departureDate,
      isBuildWeek: r.isBuildCrew,
      isStrike: r.isStrikeCrew,
      datesUnknown: hasUnknownTravelDates(r),
    }));
  return { roster: rows, totalPresent: days.find((d) => d.dateValue === date)?.totalPresent ?? null };
}

/** Annual path (no event for the year): attending member_camp_years rows for the scope's year. */
async function loadAnnualDate(orgId: string, year: number, date: string): Promise<DateHeadcount> {
  const attendees = await dbAdmin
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
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
        eq(memberCampYears.attendanceResponse, "attending"),
      ),
    );

  const relevant = attendees.filter((cy) => isPresentOnDate(cy, date) || hasUnknownTravelDates(cy));
  const campYearUserIds = relevant.map((cy) => cy.userId);
  const campYearMap = new Map(relevant.map((cy) => [cy.userId, cy]));

  const memberProfiles =
    campYearUserIds.length > 0
      ? await dbAdmin
          .select({
            id: profiles.id,
            name: profiles.name,
            dietaryRestrictions: profiles.dietaryRestrictions,
          })
          .from(profiles)
          .where(
            and(
              eq(profiles.orgId, orgId),
              inArray(profiles.role, ["member", "admin", "super_admin"]),
              inArray(profiles.id, campYearUserIds),
            ),
          )
          .orderBy(profiles.name)
      : [];

  const roster = memberProfiles.map((p) => {
    const cy = campYearMap.get(p.id);
    return {
      id: p.id,
      name: p.name ?? "Unknown",
      dietaryRestrictions: p.dietaryRestrictions,
      arrivalDate: cy?.arrivalDate ?? null,
      departureDate: cy?.departureDate ?? null,
      isBuildWeek: cy?.isBuildWeek ?? null,
      isStrike: cy?.isStrike ?? null,
      datesUnknown: cy ? hasUnknownTravelDates(cy) : false,
    };
  });

  const dailyDataRows = await dbAdmin
    .select()
    .from(dailyHeadcount)
    .where(and(eq(dailyHeadcount.dateValue, date), eq(dailyHeadcount.orgId, orgId)));
  return { roster, totalPresent: dailyDataRows[0]?.totalPresent ?? null };
}

export default async function HeadcountDetailPage({ params }: { params: Promise<{ date: string }> }) {
  const { orgId, profileId, role } = await requireAdminContext();
  const { date } = await params;

  if (!DATE_PATTERN.test(date)) {
    notFound();
  }

  // ADR-132: the selected event, the year's single event, or the annual path. requireAdminContext()
  // admitted the caller, delegates included: that is the gate result.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-3xl">{formatDate(date)}</h1>
        <AdminScopeUnavailable scope={scope} action={`/admin/headcounts/${date}`} feature="headcounts" />
      </div>
    );
  }

  // The annual roster is the scope's year, so a date from another year has no cohort to show.
  if (scope.kind === "annual" && Number(date.slice(0, 4)) !== scope.year) {
    notFound();
  }

  const { roster: rosterRows, totalPresent } =
    scope.kind === "event"
      ? await loadEventDate(orgId, scope.event.id, date)
      : await loadAnnualDate(orgId, scope.year, date);
  const scopeQuery = headcountScopeQuery(scope);

  const presentMembers = rosterRows.filter((m) => !m.datesUnknown);
  const unknownDateMembers = rosterRows.filter((m) => m.datesUnknown);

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

  // Members with any dietary restriction. `.every(r => r === "none")` is the
  // "only 'none'" case to exclude, matching the dietary headcount page —
  // .includes("none") would wrongly drop members who have both "none" and
  // a real restriction in the same array.
  const membersWithRestrictions = presentMembers.filter(
    (m) =>
      m.dietaryRestrictions && m.dietaryRestrictions.length > 0 && !m.dietaryRestrictions.every((r) => r === "none"),
  );

  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="gap-2">
        <Link href={`/admin/headcounts${scopeQuery}`}>
          <ArrowLeft className="h-4 w-4" />
          Back to Headcounts
        </Link>
      </Button>

      <div>
        <h1 className="font-bold text-3xl">{formatDate(date)}</h1>
        <p className="text-base-content/60">
          {presentMembers.length} confirmed present
          {unknownDateMembers.length > 0
            ? ` · ${unknownDateMembers.length} attending with travel dates still unknown`
            : ""}
        </p>
      </div>

      {/* Meal cards */}
      <Card title="Meals">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-lg border p-4">
            <div className="flex items-center gap-2 text-base-content/60 text-sm">
              <Sunrise className="h-4 w-4" />
              <span>Breakfast</span>
            </div>
            <p className="mt-1 font-mono font-semibold text-2xl">{totalPresent ?? presentMembers.length}</p>
          </div>
          <div className="rounded-lg border p-4">
            <div className="flex items-center gap-2 text-base-content/60 text-sm">
              <Sun className="h-4 w-4" />
              <span>Lunch</span>
            </div>
            <p className="mt-1 font-mono font-semibold text-2xl">{totalPresent ?? presentMembers.length}</p>
          </div>
          <div className="rounded-lg border p-4">
            <div className="flex items-center gap-2 text-base-content/60 text-sm">
              <Moon className="h-4 w-4" />
              <span>Dinner</span>
            </div>
            <p className="mt-1 font-mono font-semibold text-2xl">{totalPresent ?? presentMembers.length}</p>
          </div>
        </div>
      </Card>

      {/* Dietary summary */}
      <Card title="Dietary Restrictions">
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
      </Card>

      {unknownDateMembers.length > 0 && (
        <Card title={`Travel dates unknown (${unknownDateMembers.length})`} noPadding>
          <div className="flex items-start gap-3 border-base-300 border-b bg-warning/10 px-4 py-3 text-sm">
            <CalendarX className="mt-0.5 h-4 w-4 shrink-0" />
            <p>These attending members are not counted in meal headcounts until both arrival and departure are set.</p>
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
                    <td className="text-sm">{m.arrivalDate ?? "—"}</td>
                    <td className="text-sm">{m.departureDate ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Confirmed present */}
      <Card title={`Confirmed present (${presentMembers.length})`} noPadding>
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
      </Card>
    </div>
  );
}
