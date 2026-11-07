import { requireAdminContext } from "@playa-os/portal-auth/context";
import { shiftDays } from "@playa-os/portal-data/queries/event-phase";
import { Card } from "@playaos/ui-kit";
import { ChefHat, Moon, Sun, Sunrise } from "lucide-react";
import type { Metadata } from "next";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { getRequestEventScope } from "@/lib/request-event-scope";

import { BUILD_WEEK_DAYS, type BurnWindow, loadMealReport, type MealDayRow, STRIKE_DAYS } from "./meal-rows";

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

// Build/burn/strike windows anchored to the "burn" dates, with build the ~work-week before and
// strike the week after. On an event scope the burn is the event's own start/end dates (ADR-132);
// on the annual path it is the org's important_dates event week (PLA-941), which falls back to a
// Labor-Day-derived burn week when the org hasn't set its event dates.
function buildPhasesFromBurn(burn: BurnWindow): Record<Phase, PhaseConfig> {
  return {
    build: {
      name: "Build Week",
      start: shiftDays(burn.start, -BUILD_WEEK_DAYS),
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
      end: shiftDays(burn.end, STRIKE_DAYS),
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

function MealsHeader({ subtitle }: { subtitle: string }) {
  return (
    <div>
      <h1 className="flex items-center gap-2 font-bold text-3xl">
        <ChefHat className="h-8 w-8" />
        Daily Meals Headcount
      </h1>
      <p className="text-base-content/60">{subtitle}</p>
    </div>
  );
}

export default async function MealsReportPage() {
  const { orgId, profileId, role } = await requireAdminContext();

  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // requireAdminContext() above admitted the caller, delegates included: that is the gate result.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <MealsHeader subtitle="Attendance per meal by event phase" />
        <AdminScopeUnavailable scope={scope} action="/admin/reports/meals" feature="the meals report" />
      </div>
    );
  }
  const scopeLabel = scope.kind === "event" ? scope.event.name : String(scope.year);

  const report = await loadMealReport(orgId, scope);
  if (report.status === "undated_event") {
    return (
      <div className="space-y-6">
        <MealsHeader subtitle={`Attendance per meal by event phase · ${scopeLabel}`} />
        <Card>
          <p className="text-base-content/60">This event has no start date — set its dates to see meal headcounts.</p>
        </Card>
      </div>
    );
  }
  const PHASES = buildPhasesFromBurn(report.burn);

  // Group by phase
  const phaseData: Record<Phase, MealDayRow[]> = {
    build: [],
    burn: [],
    strike: [],
  };

  for (const day of report.days) {
    const phase = getPhase(PHASES, day.dateValue);
    if (phase) {
      phaseData[phase].push(day);
    }
  }

  // Calculate totals per phase per meal
  const phaseTotals: Record<Phase, Record<MealType, number>> = {
    build: { breakfast: 0, lunch: 0, dinner: 0 },
    burn: { breakfast: 0, lunch: 0, dinner: 0 },
    strike: { breakfast: 0, lunch: 0, dinner: 0 },
  };

  for (const [phase, days] of Object.entries(phaseData) as [Phase, MealDayRow[]][]) {
    const config = PHASES[phase];
    for (const day of days) {
      for (const meal of config.meals) {
        phaseTotals[phase][meal] += day.totalPresent;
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
      <MealsHeader subtitle={`Attendance per meal by event phase · ${scopeLabel}`} />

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
                {phaseData[phase].map((day) => (
                  <tr key={day.dateValue}>
                    <td className="font-medium">{formatDate(day.dateValue)}</td>
                    <td className="text-base-content/60">{getDayOfWeek(day.dateValue)}</td>
                    <td className="text-center font-mono text-lg">{day.totalPresent}</td>
                    {config.meals.includes("lunch") && (
                      <td className="text-center font-mono text-lg">{day.totalPresent}</td>
                    )}
                    <td className="text-center font-mono text-lg">{day.totalPresent}</td>
                    <td className="text-center">
                      <div className="flex flex-wrap justify-center gap-1">
                        {day.vegans > 0 && <span className="badge badge-sm badge-success">{day.vegans} vegan</span>}
                        {day.vegetarians > 0 && (
                          <span className="badge badge-sm badge-info">{day.vegetarians} veg</span>
                        )}
                        {day.glutenFree > 0 && (
                          <span className="badge badge-sm badge-warning">{day.glutenFree} GF</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {phaseData[phase].length === 0 && (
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
