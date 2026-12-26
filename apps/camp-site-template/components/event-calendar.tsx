import { buildMonth, type CalendarItem, monthsCovered } from "@/lib/calendar";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const monthName = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });

/** "August 2031" for "2031-08". */
function monthLabel(month: string): string {
  return `${monthName.format(Date.parse(`${month}-01T00:00:00Z`))} ${month.slice(0, 4)}`;
}

/** One month grid per month the items touch. */
export function EventCalendar({ items }: { items: readonly CalendarItem[] }) {
  const months = monthsCovered(items);
  if (months.length === 0) return null;
  return (
    <div className="grid gap-6 md:grid-cols-2">
      {months.map((month) => {
        const grid = buildMonth(month, items);
        return (
          <section key={month} aria-label={monthLabel(month)}>
            <h3 className="mb-2 text-lg font-semibold">{monthLabel(month)}</h3>
            <table className="w-full table-fixed border-collapse text-xs">
              <thead>
                <tr>
                  {WEEKDAYS.map((day) => (
                    <th key={day} scope="col" className="pb-1 font-medium opacity-60">
                      {day}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.weeks.map((week) => (
                  <tr key={week[0]?.date}>
                    {week.map((day) => (
                      <td
                        key={day.date}
                        className={`h-16 border border-base-300/60 p-1 align-top ${day.inMonth ? "" : "opacity-35"} ${
                          day.items.length > 0 ? "bg-primary/10" : ""
                        }`}
                      >
                        <div className="font-medium">{Number(day.date.slice(8))}</div>
                        {day.items.slice(0, 2).map((item) => (
                          <div key={item.id} className="truncate text-[0.68rem] leading-tight text-primary">
                            {item.title}
                          </div>
                        ))}
                        {day.items.length > 2 ? (
                          <div className="text-[0.68rem] opacity-60">+{day.items.length - 2}</div>
                        ) : null}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}
