import { unstable_rethrow } from "next/navigation";

import { ScopeReloadNotice, ShellScopeMatch } from "@/components/member/shell-scope";
import { logError } from "@/lib/errors/logger";
import { getPlayaos, type ImportantDate } from "@/lib/playaos";
import type { EventSelectionScope } from "@/lib/playaos/event-selection";
import { globalBackend } from "@/lib/playaos/flag";
import { loadInSelectedScope } from "@/lib/playaos/member-page-scope";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { getMemberToken } from "@/lib/playaos/token";

function formatDateRange(date: string, endDate: string | null): string {
  const start = new Date(`${date}T00:00:00`);
  const formatted = start.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  if (!endDate) return formatted;
  const end = new Date(`${endDate}T00:00:00`);
  return `${formatted} – ${end.toLocaleDateString("en-US", { month: "long", day: "numeric" })}`;
}

const categoryLabels: Record<string, string> = {
  dues: "Dues",
  documents: "Documents",
  tickets: "Tickets",
  event: "Event",
  other: "Other",
};

const categoryColors: Record<string, string> = {
  dues: "badge-primary",
  documents: "badge-secondary",
  tickets: "badge-error",
  event: "badge-outline",
  other: "badge-outline",
};

function DateCard({ date, dimmed = false }: { date: ImportantDate; dimmed?: boolean }) {
  const category = date.category ?? "event";
  return (
    <div
      className={`flex flex-col gap-1 rounded-lg border border-base-300 bg-base-100 p-4 ${dimmed ? "opacity-50" : ""}`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className={`font-medium ${dimmed ? "" : "text-base-content"}`}>{date.title}</p>
        <span className={`badge badge-sm shrink-0 ${categoryColors[category] || "badge-outline"}`}>
          {categoryLabels[category] || category}
        </span>
      </div>
      <p className="text-base-content/60 text-sm">{formatDateRange(date.date, date.endDate)}</p>
      {date.description && <p className="text-base-content/70 text-sm">{date.description}</p>}
    </div>
  );
}

export default async function MemberImportantDatesPage() {
  const year = new Date().getFullYear();
  const today = new Date().toISOString().split("T")[0];

  const memberToken = await getMemberToken();

  let dates: ImportantDate[] = [];
  let scope: EventSelectionScope | undefined;
  if (globalBackend() === "playaos") {
    const { domains } = await requirePlayaosMember();
    // The shell's selected event (playa-0i3qp.11.140). Without a selection the page sends the active
    // year as on main: `GET /important-dates` with no scope lists every visible date, not one year's.
    // A failed read propagates to the error boundary (#2522 review, r4563980113): swallowing it would
    // leave the scope unresolved, which the shell-scope check reads as a mismatch and reloads forever.
    const loaded = await loadInSelectedScope(domains, async (selected) =>
      domains.importantDates.list(selected ?? { year: await domains.importantDates.getActiveYear() }),
    );
    if (loaded.kind === "pick") return <ScopeReloadNotice />;
    dates = loaded.value;
    scope = loaded.scope;
  } else {
    try {
      dates = memberToken ? await getPlayaos(memberToken).importantDates.list({ year }) : [];
    } catch (error) {
      unstable_rethrow(error);
      // The legacy page has no event scope, so an empty list is still its failure state.
      logError(error, { action: "member.importantDates.fetch" });
    }
  }

  const active: ImportantDate[] = [];
  const upcoming: ImportantDate[] = [];
  const past: ImportantDate[] = [];

  for (const d of dates) {
    const endDate = d.endDate ?? d.date;
    if (d.date <= today && endDate >= today) {
      active.push(d);
    } else if (d.date > today) {
      upcoming.push(d);
    } else {
      past.push(d);
    }
  }

  return (
    <ShellScopeMatch scope={scope}>
      <div className="container max-w-2xl space-y-8 py-6">
        <h1 className="font-bold text-2xl">Important Dates</h1>

        {active.length > 0 && (
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 font-semibold text-lg">
              <span className="badge badge-success badge-sm">Active</span>
              Happening Now
            </h2>
            <div className="space-y-3">
              {active.map((d) => (
                <div key={d.id} className="border-success border-l-4 pl-1">
                  <DateCard date={d} />
                </div>
              ))}
            </div>
          </section>
        )}

        {upcoming.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-semibold text-lg">Upcoming</h2>
            <div className="space-y-3">
              {upcoming.map((d) => (
                <DateCard key={d.id} date={d} />
              ))}
            </div>
          </section>
        )}

        {active.length === 0 && upcoming.length === 0 && (
          <p className="text-base-content/60">No upcoming dates at this time.</p>
        )}

        {past.length > 0 && (
          <details className="group">
            <summary className="cursor-pointer list-none">
              <h2 className="inline font-semibold text-base text-base-content/50 hover:text-base-content/80">
                Past Dates ({past.length})
              </h2>
            </summary>
            <div className="mt-3 space-y-3">
              {past.map((d) => (
                <DateCard key={d.id} date={d} dimmed />
              ))}
            </div>
          </details>
        )}
      </div>
    </ShellScopeMatch>
  );
}
