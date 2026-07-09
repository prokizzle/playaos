import { headers } from "next/headers";

import { dbAdmin } from "@playa-os/db/client";
import { importantDates } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getOrCreateCalendarFeedToken } from "@playa-os/portal-data/calendar/feed-token";
import { Card } from "@playaos/ui-kit";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { Calendar, CalendarPlus, Download } from "lucide-react";

interface ImportantDate {
  id: string;
  title: string;
  description: string | null;
  date: string;
  endDate: string | null;
  category: string | null;
}

function bucketDates(dates: ImportantDate[], today: string) {
  const active: ImportantDate[] = [];
  const upcoming: ImportantDate[] = [];
  const past: ImportantDate[] = [];

  for (const d of dates) {
    const start = d.date;
    const end = d.endDate ?? d.date;

    if (start <= today && end >= today) {
      active.push(d);
    } else if (start > today) {
      upcoming.push(d);
    } else {
      past.push(d);
    }
  }

  return { active, upcoming, past };
}

function formatDateDisplay(date: string, endDate: string | null) {
  const fmt = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    });

  return endDate ? `${fmt(date)} – ${fmt(endDate)}` : fmt(date);
}

const categoryColors: Record<string, string> = {
  dues: "badge-primary",
  documents: "badge-secondary",
  tickets: "badge-error",
  event: "badge-outline",
  system: "badge-warning",
  other: "badge-ghost",
};

function DateCard({ date }: { date: ImportantDate }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-base-300 p-4">
      <Calendar aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold">{date.title}</h3>
          {date.category && (
            <span className={`badge badge-sm ${categoryColors[date.category] ?? "badge-ghost"}`}>{date.category}</span>
          )}
        </div>
        <p className="mt-1 text-base-content/60 text-sm">{formatDateDisplay(date.date, date.endDate)}</p>
        {date.description && <p className="mt-1 text-base-content/70 text-sm">{date.description}</p>}
      </div>
    </div>
  );
}

export default async function MemberImportantDatesPage() {
  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  const feedToken = await getOrCreateCalendarFeedToken(orgId);
  const headerStore = await headers();
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host") ?? "";
  const feedPath = `/api/calendar/${feedToken}.ics`;
  const httpsUrl = `https://${host}${feedPath}`;
  const webcalUrl = `webcal://${host}${feedPath}`;

  const dates = await dbAdmin
    .select({
      id: importantDates.id,
      title: importantDates.title,
      description: importantDates.description,
      date: importantDates.date,
      endDate: importantDates.endDate,
      category: importantDates.category,
    })
    .from(importantDates)
    .where(
      and(
        eq(importantDates.year, year),
        eq(importantDates.orgId, orgId),
        or(eq(importantDates.isVisible, true), isNull(importantDates.isVisible)),
      ),
    )
    .orderBy(asc(importantDates.date));

  // Build a YYYY-MM-DD string from the server runtime's local calendar date.
  // This avoids converting through UTC, but is not org/user timezone-aware.
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const { active, upcoming, past } = bucketDates(dates, today);

  return (
    <div className="container space-y-6 py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-bold text-2xl">Important Dates</h1>
          <p className="mt-1 text-base-content/60">Key dates and deadlines for {year}</p>
        </div>
        {host && (
          <div className="flex flex-wrap gap-2">
            <a className="btn btn-primary btn-sm" href={webcalUrl}>
              <CalendarPlus aria-hidden="true" className="h-4 w-4" />
              Subscribe
            </a>
            <a className="btn btn-ghost btn-sm" href={httpsUrl} download>
              <Download aria-hidden="true" className="h-4 w-4" />
              Download .ics
            </a>
          </div>
        )}
      </div>

      {dates.length === 0 ? (
        <div className="card bg-base-200">
          <div className="card-body text-center text-base-content/60">
            <Calendar aria-hidden="true" className="mx-auto h-8 w-8" />
            <p className="mt-2">No important dates have been published yet.</p>
          </div>
        </div>
      ) : (
        <>
          {active.length > 0 && (
            <Card title="Happening Now">
              <div className="grid gap-3 sm:grid-cols-2">
                {active.map((d) => (
                  <DateCard key={d.id} date={d} />
                ))}
              </div>
            </Card>
          )}

          {upcoming.length > 0 && (
            <Card title="Upcoming">
              <div className="grid gap-3 sm:grid-cols-2">
                {upcoming.map((d) => (
                  <DateCard key={d.id} date={d} />
                ))}
              </div>
            </Card>
          )}

          {past.length > 0 && (
            <Card title="Past">
              <div className="grid gap-3 opacity-60 sm:grid-cols-2">
                {past.map((d) => (
                  <DateCard key={d.id} date={d} />
                ))}
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
