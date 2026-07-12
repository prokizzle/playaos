import { dbAdmin } from "@playa-os/db/client";
import { dailyHeadcount } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { getEventPhaseBounds, shiftDays } from "@playa-os/portal-data/queries/event-phase";
import { and, eq, gte, lte } from "drizzle-orm";
import { ChefHat, Moon, Sun, Sunrise } from "lucide-react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Daily Meals Headcount | Reports",
  description: "Breakfast, lunch, and dinner attendance by event phase",
};

type Phase = "build" | "burn" | "strike";
type MealType = "breakfast" | "lunch" | "dinner";

interface PhaseConfig {
  name: string;
  start: string;
  end: string;
  meals: readonly MealType[];
  color: string;
}

// Build/burn/strike windows anchored to the org's event ("burn") dates — from important_dates
// (PLA-941), honoring multi-day end_date — with build the ~work-week before and strike the week
// after. getEventPhaseBounds falls back to a Labor-Day-derived burn week when the org hasn't set
// its event dates, so this is no longer hardcoded to a fixed Aug 25–Sep 1 window.
function buildPhasesFromBurn(burn: { start: string; end: string }): Record<Phase, PhaseConfig> {
  return {
    build: {
      name: "Build Week",
      start: shiftDays(burn.start, -5),
      end: shiftDays(burn.start, -1),
      meals: ["breakfast", "lunch", "dinner"],
      color: "bg-warning/10 border-warning/30",
    },
    burn: {
      name: "Burn Week",
      start: burn.start,
      end: burn.end,
      meals: ["breakfast", "dinner"],
      color: "bg-error/10 border-error/30",
    },
    strike: {
      name: "Strike",
      start: shiftDays(burn.end, 1),
      end: shiftDays(burn.end, 7),
      meals: ["breakfast", "lunch", "dinner"],
      color: "bg-info/10 border-info/30",
    },
  };
}

function getPhase(phases: Record<Phase, PhaseConfig>, dateStr: string): Phase | null {
  const date = new Date(dateStr);
  for (const [phase, config] of Object.entries(phases) as [Phase, PhaseConfig][]) {
    const start = new Date(config.start);
    const end = new Date(config.end);
    if (date >= start && date <= end) {
      return phase;
    }
  }
  return null;
}

function formatDate(dateStr: string): string {
  const date = new Date(`${dateStr}T12:00:00`); // Avoid timezone issues
  return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

function getDayOfWeek(dateStr: string): string {
  const date = new Date(`${dateStr}T12:00:00`);
  return date.toLocaleDateString("en-US", { weekday: "long" });
}

const mealIcons: Record<MealType, React.ReactNode> = {
  breakfast: <Sunrise className="h-4 w-4" />,
  lunch: <Sun className="h-4 w-4" />,
  dinner: <Moon className="h-4 w-4" />,
};

export default async function MealsReportPage() {
  const { orgId } = await requireAdminContext();

  // Year-scope per §V.V1 + §V.V3: derive year from data (active camp year),
  // not the server clock. Reject when no active year is configured so we
  // can't silently query the wrong cohort.
  const activeYear = await getActiveYear(orgId);
  const year = activeYear?.year;

  if (!year) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="flex items-center gap-2 font-bold text-3xl">
            <ChefHat className="h-8 w-8" />
            Daily Meals Headcount
          </h1>
          <p className="text-base-content/60">No active camp year configured for this org.</p>
        </div>
      </div>
    );
  }

  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;

  const [headcounts, burn] = await Promise.all([
    dbAdmin
      .select()
      .from(dailyHeadcount)
      .where(
        and(
          eq(dailyHeadcount.orgId, orgId),
          gte(dailyHeadcount.dateValue, yearStart),
          lte(dailyHeadcount.dateValue, yearEnd),
        ),
      )
      .orderBy(dailyHeadcount.dateValue),
    getEventPhaseBounds(orgId, year),
  ]);
  const PHASES = buildPhasesFromBurn(burn);

  // Group by phase
  const phaseData: Record<Phase, typeof headcounts> = {
    build: [],
    burn: [],
    strike: [],
  };

  for (const day of headcounts) {
    if (!day.dateValue) continue;
    const phase = getPhase(PHASES, day.dateValue);
    if (phase) {
      phaseData[phase]?.push(day);
    }
  }

  // Calculate totals per phase per meal
  const phaseTotals: Record<Phase, Record<MealType, number>> = {
    build: { breakfast: 0, lunch: 0, dinner: 0 },
    burn: { breakfast: 0, lunch: 0, dinner: 0 },
    strike: { breakfast: 0, lunch: 0, dinner: 0 },
  };

  for (const [phase, days] of Object.entries(phaseData) as [Phase, typeof headcounts][]) {
    const config = PHASES[phase];
    for (const day of days ?? []) {
      for (const meal of config.meals) {
        phaseTotals[phase][meal] += day.totalPresent ?? 0;
      }
    }
  }

  // Grand totals
  const grandTotals: Record<MealType, number> = { breakfast: 0, lunch: 0, dinner: 0 };
  for (const phase of Object.keys(phaseTotals) as Phase[]) {
    for (const meal of ["breakfast", "lunch", "dinner"] as MealType[]) {
      if (PHASES[phase].meals.includes(meal)) {
        grandTotals[meal] += phaseTotals[phase][meal];
      }
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="flex items-center gap-2 font-bold text-3xl">
          <ChefHat className="h-8 w-8" />
          Daily Meals Headcount
        </h1>
        <p className="text-base-content/60">Attendance per meal by event phase</p>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex items-center gap-2 text-base-content/60">
              <Sunrise className="h-5 w-5" />
              <span className="text-sm">Total Breakfasts</span>
            </div>
            <p className="font-bold text-2xl">{grandTotals.breakfast.toLocaleString()}</p>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex items-center gap-2 text-base-content/60">
              <Sun className="h-5 w-5" />
              <span className="text-sm">Total Lunches</span>
            </div>
            <p className="font-bold text-2xl">{grandTotals.lunch.toLocaleString()}</p>
            <p className="text-base-content/60 text-xs">Build + Strike only</p>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex items-center gap-2 text-base-content/60">
              <Moon className="h-5 w-5" />
              <span className="text-sm">Total Dinners</span>
            </div>
            <p className="font-bold text-2xl">{grandTotals.dinner.toLocaleString()}</p>
          </div>
        </div>
      </div>

      {/* Phase Tables */}
      {(Object.entries(PHASES) as [Phase, (typeof PHASES)[Phase]][]).map(([phase, config]) => (
        <div key={phase} className={`rounded-lg border ${config.color}`}>
          <div className="border-b p-4">
            <h2 className="font-semibold text-lg">{config.name}</h2>
            <p className="text-base-content/60 text-sm">
              {formatDate(config.start)} – {formatDate(config.end)}
              <span className="ml-2">
                ({config.meals.includes("lunch") ? "Breakfast, Lunch, Dinner" : "Breakfast & Dinner only"})
              </span>
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Day</th>
                  <th className="text-center">
                    <div className="flex items-center justify-center gap-1">{mealIcons.breakfast} Breakfast</div>
                  </th>
                  {config.meals.includes("lunch") && (
                    <th className="text-center">
                      <div className="flex items-center justify-center gap-1">{mealIcons.lunch} Lunch</div>
                    </th>
                  )}
                  <th className="text-center">
                    <div className="flex items-center justify-center gap-1">{mealIcons.dinner} Dinner</div>
                  </th>
                  <th className="text-center">Dietary Notes</th>
                </tr>
              </thead>
              <tbody>
                {phaseData[phase]
                  ?.filter((d) => d.dateValue)
                  .map((day) => (
                    <tr key={day.dateValue}>
                      <td className="font-medium">{formatDate(day.dateValue ?? "")}</td>
                      <td className="text-base-content/60">{getDayOfWeek(day.dateValue ?? "")}</td>
                      <td className="text-center font-mono text-lg">{day.totalPresent ?? 0}</td>
                      {config.meals.includes("lunch") && (
                        <td className="text-center font-mono text-lg">{day.totalPresent ?? 0}</td>
                      )}
                      <td className="text-center font-mono text-lg">{day.totalPresent ?? 0}</td>
                      <td className="text-center">
                        <div className="flex flex-wrap justify-center gap-1">
                          {(day.vegans ?? 0) > 0 && (
                            <span className="badge badge-sm badge-success">{day.vegans} vegan</span>
                          )}
                          {(day.vegetarians ?? 0) > 0 && (
                            <span className="badge badge-sm badge-info">{day.vegetarians} veg</span>
                          )}
                          {(day.glutenFree ?? 0) > 0 && (
                            <span className="badge badge-sm badge-warning">{day.glutenFree} GF</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                {(!phaseData[phase] || phaseData[phase]?.length === 0) && (
                  <tr>
                    <td colSpan={config.meals.includes("lunch") ? 6 : 5} className="text-center text-base-content/60">
                      No attendance data for this phase
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="font-semibold">
                  <td colSpan={2}>Phase Total (meal servings)</td>
                  <td className="text-center">{phaseTotals[phase].breakfast}</td>
                  {config.meals.includes("lunch") && <td className="text-center">{phaseTotals[phase].lunch}</td>}
                  <td className="text-center">{phaseTotals[phase].dinner}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      ))}

      {/* Legend */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h3 className="font-semibold">Meal Schedule Notes</h3>
          <ul className="mt-2 list-inside list-disc space-y-1 text-base-content/80 text-sm">
            <li>
              <strong>Build Week:</strong> Full meal service (breakfast, lunch, dinner) for early arrival crew
            </li>
            <li>
              <strong>Burn Week:</strong> Breakfast and dinner only – campers typically eat lunch on playa
            </li>
            <li>
              <strong>Strike:</strong> Full meal service (breakfast, lunch, dinner) for teardown crew
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
