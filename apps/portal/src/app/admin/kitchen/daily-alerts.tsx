"use client";

import { AlertTriangle, Syringe, Users } from "lucide-react";

interface AllergyAlert {
  date: string | null;
  year: number | null;
  dietary_restrictions: string[] | null;
  epipen_count: number | null;
  total_with_restrictions: number | null;
}

interface Headcount {
  date_value: string | null;
  total_present: number | null;
  vegans: number | null;
  vegetarians: number | null;
  gluten_free: number | null;
  dairy_free: number | null;
  nut_allergies: number | null;
}

interface DailyAlertsProps {
  alerts: AllergyAlert[];
  headcounts: Headcount[];
}

export function DailyAlerts({ alerts, headcounts }: DailyAlertsProps) {
  // Combine alerts with headcount data, filtering out null dates
  const validAlerts = alerts.filter((a): a is AllergyAlert & { date: string } => a.date !== null);
  const validHeadcounts = headcounts.filter((h): h is Headcount & { date_value: string } => h.date_value !== null);
  const alertsByDate = new Map(validAlerts.map((a) => [a.date, a]));
  const headcountsByDate = new Map(validHeadcounts.map((h) => [h.date_value, h]));

  // Get all unique dates
  const allDates = new Set([...alertsByDate.keys(), ...headcountsByDate.keys()]);
  const sortedDates = Array.from(allDates).sort();

  if (sortedDates.length === 0) {
    return (
      <div className="card bg-base-200">
        <div className="card-body text-center text-base-content/60">
          <p>No arrival data available yet.</p>
          <p className="text-sm">Dietary alerts will appear once members set arrival dates.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="table-zebra table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Total Present</th>
            <th>Dietary Restrictions</th>
            <th>Epipen Holders</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {sortedDates.map((date) => {
            const alert = alertsByDate.get(date);
            const headcount = headcountsByDate.get(date);
            const hasEpipens = (alert?.epipen_count ?? 0) > 0;

            return (
              <tr key={date} className={hasEpipens ? "bg-warning/10" : ""}>
                <td className="font-medium">
                  {new Date(`${date}T00:00:00`).toLocaleDateString("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  })}
                </td>
                <td>
                  <div className="flex items-center gap-1">
                    <Users className="h-4 w-4" />
                    {headcount?.total_present ?? "—"}
                  </div>
                </td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    {headcount?.vegans ? (
                      <span className="badge badge-success badge-sm">{headcount.vegans} vegan</span>
                    ) : null}
                    {headcount?.vegetarians ? (
                      <span className="badge badge-info badge-sm">{headcount.vegetarians} vegetarian</span>
                    ) : null}
                    {headcount?.gluten_free ? (
                      <span className="badge badge-warning badge-sm">{headcount.gluten_free} GF</span>
                    ) : null}
                    {headcount?.dairy_free ? (
                      <span className="badge badge-secondary badge-sm">{headcount.dairy_free} DF</span>
                    ) : null}
                    {headcount?.nut_allergies ? (
                      <span className="badge badge-error badge-sm">{headcount.nut_allergies} nut allergy</span>
                    ) : null}
                  </div>
                </td>
                <td>
                  {hasEpipens ? (
                    <div className="flex items-center gap-1 font-semibold text-warning">
                      <Syringe className="h-4 w-4" />
                      {alert?.epipen_count}
                    </div>
                  ) : (
                    <span className="text-base-content/60">—</span>
                  )}
                </td>
                <td>
                  {alert?.dietary_restrictions && alert.dietary_restrictions.length > 0 ? (
                    <div className="flex items-center gap-1">
                      <AlertTriangle className="h-4 w-4 text-warning" />
                      <span className="text-sm">
                        {alert.dietary_restrictions.slice(0, 3).join(", ")}
                        {alert.dietary_restrictions.length > 3 && (
                          <span className="text-base-content/60"> +{alert.dietary_restrictions.length - 3} more</span>
                        )}
                      </span>
                    </div>
                  ) : (
                    <span className="text-base-content/60 text-sm">No specific alerts</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
