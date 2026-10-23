import { redirect } from "next/navigation";

import { Moon, Sun, Sunrise } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { getPlayaos, type MealHeadcountRow } from "@/lib/playaos";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { getMemberToken } from "@/lib/playaos/token";
import type { EventPhaseDates } from "@/lib/queries/event-phases";
import { getEventPhaseDates } from "@/lib/queries/event-phases";
import { createServiceClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Daily Meals Headcount | Reports",
  description: "Breakfast, lunch, and dinner attendance by event phase",
};

interface PhaseConfig {
  name: string;
  start: string;
  end: string;
  meals: readonly MealType[];
  color: string;
}

type Phase = "build" | "burn" | "strike";
type MealType = "breakfast" | "lunch" | "dinner";

/**
 * How many plates to cook for a given day.
 *
 * daily_headcount carries two populations: total_present (attending with known travel
 * dates) and projected_present (that plus date-less attendees spread along the known
 * arrival/departure curve). Every dietary column is scaled to the latter, so meals are
 * counted the same way — otherwise the badges can exceed the headcount they sit beside.
 * Falls back to the confirmed count only if the projection is somehow absent.
 */
function mealCount(day: { projected_present: number | null; total_present: number | null }): number {
  return day.projected_present ?? day.total_present ?? 0;
}

function buildPhases(dates: EventPhaseDates): Record<Phase, PhaseConfig> {
  return {
    build: {
      name: "Build Week",
      start: dates.buildWeek.start,
      end: dates.buildWeek.end,
      meals: ["breakfast", "lunch", "dinner"],
      color: "bg-warning/10 border-warning/30",
    },
    burn: {
      name: "Burn Week",
      start: dates.burnWeek.start,
      end: dates.burnWeek.end,
      meals: ["breakfast", "dinner"],
      color: "bg-error/10 border-error/30",
    },
    strike: {
      name: "Strike",
      start: dates.strike.start,
      end: dates.strike.end,
      meals: ["breakfast", "lunch", "dinner"],
      color: "bg-info/10 border-info/30",
    },
  };
}

function getPhase(dateStr: string, phases: Record<Phase, PhaseConfig>): Phase | null {
  const date = new Date(dateStr);
  for (const [phase, config] of Object.entries(phases)) {
    const start = new Date(config.start);
    const end = new Date(config.end);
    if (date >= start && date <= end) {
      return phase as Phase;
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
  const eventDates = await (async () => {
    if (globalBackend() === "playaos") {
      const domains = await requirePlayaosAdmin();
      return domains.importantDates.getEventPhases(await domains.importantDates.getActiveYear());
    }
    return getEventPhaseDates(createServiceClient());
  })();
  if (!eventDates) {
    return (
      <div className="py-12 text-center text-base-content/60">
        Event dates have not been configured for this year yet. Meal reports will be available once burn week dates are
        set.
      </div>
    );
  }
  const PHASES = buildPhases(eventDates);

  // Daily headcount through the facade (PLA-1189).
  const memberToken = await getMemberToken();
  if (!memberToken) {
    redirect("/login");
  }
  let headcounts: MealHeadcountRow[];
  try {
    headcounts = await getPlayaos(memberToken).reports.listMealHeadcount();
  } catch {
    return (
      <div className="py-12 text-center text-base-content/60">
        Unable to load headcount data right now. Please try again later.
      </div>
    );
  }

  // Group by phase
  const phaseData: Record<Phase, typeof headcounts> = {
    build: [],
    burn: [],
    strike: [],
  };

  for (const day of headcounts ?? []) {
    if (!day.date_value) continue;
    const phase = getPhase(day.date_value, PHASES);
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

  // Meal counts follow projected_present, not total_present. The dietary badges below are
  // already projected, so pairing them with the confirmed count would render impossible
  // rows ("10 served, 14 vegan") and, worse, plan meals for fewer people than we expect.
  for (const [phase, days] of Object.entries(phaseData) as [Phase, typeof headcounts][]) {
    const config = PHASES[phase];
    for (const day of days ?? []) {
      for (const meal of config.meals) {
        phaseTotals[phase][meal] += mealCount(day);
      }
    }
  }

  // Grand totals
  const grandTotals: Record<MealType, number> = { breakfast: 0, lunch: 0, dinner: 0 };
  for (const phase of Object.keys(phaseTotals) as Phase[]) {
    for (const meal of ["breakfast", "lunch", "dinner"] as MealType[]) {
      if (PHASES[phase].meals.includes(meal as never)) {
        grandTotals[meal] += phaseTotals[phase][meal];
      }
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Daily Meals Headcount"
        subtitle="Plates per meal by event phase — projected, so attendees who haven't given travel dates are still fed"
      />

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
      {(Object.entries(PHASES) as [Phase, PhaseConfig][]).map(([phase, config]) => (
        <div key={phase} className={`rounded-lg border ${config.color}`}>
          <div className="border-b p-4">
            <h2 className="font-semibold text-lg">{config.name}</h2>
            <p className="text-base-content/60 text-sm">
              {formatDate(config.start)} – {formatDate(config.end)}
              <span className="ml-2">
                ({config.meals.includes("lunch" as never) ? "Breakfast, Lunch, Dinner" : "Breakfast & Dinner only"})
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
                  {config.meals.includes("lunch" as never) && (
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
                  ?.filter((d) => d.date_value)
                  .map((day) => (
                    <tr key={day.date_value}>
                      <td className="font-medium">{formatDate(day.date_value ?? "")}</td>
                      <td className="text-base-content/60">{getDayOfWeek(day.date_value ?? "")}</td>
                      <td className="text-center font-mono text-lg">{mealCount(day)}</td>
                      {config.meals.includes("lunch" as never) && (
                        <td className="text-center font-mono text-lg">{mealCount(day)}</td>
                      )}
                      <td className="text-center font-mono text-lg">{mealCount(day)}</td>
                      <td className="text-center">
                        <div className="flex flex-wrap justify-center gap-1">
                          {(day.vegans ?? 0) > 0 && (
                            <span className="badge badge-sm badge-success">{day.vegans} vegan</span>
                          )}
                          {(day.vegetarians ?? 0) > 0 && (
                            <span className="badge badge-sm badge-info">{day.vegetarians} veg</span>
                          )}
                          {(day.gluten_free ?? 0) > 0 && (
                            <span className="badge badge-sm badge-warning">{day.gluten_free} GF</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                {(!phaseData[phase] || phaseData[phase]?.length === 0) && (
                  <tr>
                    <td
                      colSpan={config.meals.includes("lunch" as never) ? 6 : 5}
                      className="text-center text-base-content/60"
                    >
                      No attendance data for this phase
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="font-semibold">
                  <td colSpan={2}>Phase Total (meal servings)</td>
                  <td className="text-center">{phaseTotals[phase].breakfast}</td>
                  {config.meals.includes("lunch" as never) && (
                    <td className="text-center">{phaseTotals[phase].lunch}</td>
                  )}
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
