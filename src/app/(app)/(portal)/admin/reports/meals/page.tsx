import { eq } from "drizzle-orm";
import { ChefHat, Moon, Sun, Sunrise } from "lucide-react";
import type { Metadata } from "next";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { dailyHeadcount } from "@/lib/drizzle/schema/schema";

export const metadata: Metadata = {
  title: "Daily Meals Headcount | Reports",
  description: "Breakfast, lunch, and dinner attendance by event phase",
};

// Event phase definitions (2025 dates - TODO: make configurable via important_dates)
const PHASES = {
  build: {
    name: "Build Week",
    start: "2025-08-20",
    end: "2025-08-24",
    meals: ["breakfast", "lunch", "dinner"] as const,
    color: "bg-warning/10 border-warning/30",
  },
  burn: {
    name: "Burn Week",
    start: "2025-08-25",
    end: "2025-09-01",
    meals: ["breakfast", "dinner"] as const,
    color: "bg-error/10 border-error/30",
  },
  strike: {
    name: "Strike",
    start: "2025-09-02",
    end: "2025-09-08",
    meals: ["breakfast", "lunch", "dinner"] as const,
    color: "bg-info/10 border-info/30",
  },
} as const;

type Phase = keyof typeof PHASES;
type MealType = "breakfast" | "lunch" | "dinner";

function getPhase(dateStr: string): Phase | null {
  const date = new Date(dateStr);
  for (const [phase, config] of Object.entries(PHASES)) {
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
  const { orgId } = await requireOrgContext();
  // Fetch daily headcount
  const headcounts = await db
    .select()
    .from(dailyHeadcount)
    .where(eq(dailyHeadcount.orgId, orgId))
    .orderBy(dailyHeadcount.dateValue);

  // Group by phase
  const phaseData: Record<Phase, typeof headcounts> = {
    build: [],
    burn: [],
    strike: [],
  };

  for (const day of headcounts) {
    if (!day.dateValue) continue;
    const phase = getPhase(day.dateValue);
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
      if (PHASES[phase].meals.includes(meal as never)) {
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
        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="flex items-center gap-2 text-base-content/60">
              <Sunrise className="h-5 w-5" />
              <span className="text-sm">Total Breakfasts</span>
            </div>
            <p className="font-bold text-2xl">{grandTotals.breakfast.toLocaleString()}</p>
          </div>
        </div>
        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="flex items-center gap-2 text-base-content/60">
              <Sun className="h-5 w-5" />
              <span className="text-sm">Total Lunches</span>
            </div>
            <p className="font-bold text-2xl">{grandTotals.lunch.toLocaleString()}</p>
            <p className="text-base-content/60 text-xs">Build + Strike only</p>
          </div>
        </div>
        <div className="card border border-base-300 bg-base-100 shadow-sm">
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
                  ?.filter((d) => d.dateValue)
                  .map((day) => (
                    <tr key={day.dateValue}>
                      <td className="font-medium">{formatDate(day.dateValue ?? "")}</td>
                      <td className="text-base-content/60">{getDayOfWeek(day.dateValue ?? "")}</td>
                      <td className="text-center font-mono text-lg">{day.totalPresent ?? 0}</td>
                      {config.meals.includes("lunch" as never) && (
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
      <div className="card border border-base-300 bg-base-100 shadow-sm">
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
