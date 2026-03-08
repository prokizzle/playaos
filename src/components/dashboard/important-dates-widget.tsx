import { CalendarDays } from "lucide-react";

interface ImportantDate {
  id: string;
  title: string;
  description: string | null;
  date: string;
  category: string;
}

interface ImportantDatesWidgetProps {
  dates: ImportantDate[];
}

export function ImportantDatesWidget({ dates }: ImportantDatesWidgetProps) {
  const categoryColors: Record<string, string> = {
    dues: "badge-primary",
    documents: "badge-secondary",
    tickets: "badge-error",
    event: "badge-outline",
  };

  // Sort by date and filter to upcoming
  const upcomingDates = dates
    .filter((d) => new Date(d.date) >= new Date())
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
    .slice(0, 5);

  if (upcomingDates.length === 0) {
    return null;
  }

  return (
    <div className="card bg-base-100 shadow-sm">
      <div className="card-body">
        <h2 className="card-title flex items-center gap-2">
          <CalendarDays className="h-5 w-5" />
          Important Dates
        </h2>

        <div className="space-y-4">
          {upcomingDates.map((d) => {
            const date = new Date(d.date);
            const daysUntil = Math.ceil((date.getTime() - Date.now()) / (1000 * 60 * 60 * 24));

            return (
              <div key={d.id} className="flex items-start gap-4">
                <div className="min-w-[50px] text-center">
                  <p className="font-bold text-2xl">{date.getDate()}</p>
                  <p className="text-base-content/60 text-xs uppercase">
                    {date.toLocaleString("default", { month: "short" })}
                  </p>
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <p className="font-medium">{d.title}</p>
                    <span className={`badge text-xs ${categoryColors[d.category] || "badge-outline"}`}>
                      {d.category}
                    </span>
                  </div>
                  {d.description && <p className="text-base-content/60 text-sm">{d.description}</p>}
                  <p className="mt-1 text-base-content/60 text-xs">
                    {daysUntil === 0 ? "Today" : daysUntil === 1 ? "Tomorrow" : `In ${daysUntil} days`}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
