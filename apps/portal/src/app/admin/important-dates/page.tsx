import { db } from "@playa-os/db/client";
import { importantDates } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { Card, PageHeader } from "@playaos/ui-kit";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { Calendar } from "lucide-react";
import type { Metadata } from "next";

import { getCampSettingsMap } from "@/app/member/dashboard/queries/camp-settings";

import {
  bucketDates,
  categoryColors,
  currentDateInTz,
  formatDateRange,
  type ImportantDate,
  resolveTimeZone,
} from "./important-dates-helpers";

export const metadata: Metadata = {
  title: "Important Dates | Admin",
  description: "Key camp dates and deadlines",
};

// No org-wide camp timezone is stored yet; fall back to the de-facto camp tz.
const DEFAULT_CAMP_TZ = "America/Los_Angeles";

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
        <p className="mt-1 text-base-content/60 text-sm">{formatDateRange(date.date, date.endDate)}</p>
        {date.description && <p className="mt-1 text-base-content/70 text-sm">{date.description}</p>}
      </div>
    </div>
  );
}

export default async function AdminImportantDatesPage() {
  const { orgId } = await requireAdminContext();
  // Year from the active camp year, not the server clock (the member page's
  // new Date().getFullYear() is the anti-pattern CLAUDE.md warns against).
  const year = await getActiveCampYear(orgId);
  const settings = await getCampSettingsMap(orgId);
  // camp_settings.timezone is free-form; guard against an empty/invalid value.
  const campTz = resolveTimeZone(settings.timezone, DEFAULT_CAMP_TZ);

  const dates: ImportantDate[] = await db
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

  // "Today" in the camp timezone so the past/upcoming split is correct near midnight.
  const today = currentDateInTz(campTz);
  const { active, upcoming, past } = bucketDates(dates, today);

  return (
    <div className="space-y-6">
      <PageHeader title="Important dates" subtitle={`Key camp dates and deadlines · ${year}`} />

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
            <Card title="Happening now">
              <div className="grid gap-3 sm:grid-cols-2">
                {active.map((dt) => (
                  <DateCard key={dt.id} date={dt} />
                ))}
              </div>
            </Card>
          )}

          {upcoming.length > 0 && (
            <Card title="Upcoming">
              <div className="grid gap-3 sm:grid-cols-2">
                {upcoming.map((dt) => (
                  <DateCard key={dt.id} date={dt} />
                ))}
              </div>
            </Card>
          )}

          {past.length > 0 && (
            <Card title="Past">
              <div className="grid gap-3 opacity-60 sm:grid-cols-2">
                {past.map((dt) => (
                  <DateCard key={dt.id} date={dt} />
                ))}
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
