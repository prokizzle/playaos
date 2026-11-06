import { dbAdmin } from "@playa-os/db/client";
import { importantDates } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { Card, PageHeader } from "@playaos/ui-kit";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { Calendar } from "lucide-react";
import type { Metadata } from "next";

import { getCampSettingsMap } from "@/app/member/dashboard/queries/camp-settings";
import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { getRequestEventScope } from "@/lib/request-event-scope";

import {
  bucketDates,
  categoryColors,
  currentDateInTz,
  DEFAULT_CAMP_TZ,
  formatDateRange,
  type ImportantDate,
  resolveTimeZone,
} from "./important-dates-helpers";

export const metadata: Metadata = {
  title: "Important Dates | Admin",
  description: "Key camp dates and deadlines",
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
        <p className="mt-1 text-base-content/60 text-sm">{formatDateRange(date.date, date.endDate)}</p>
        {date.description && <p className="mt-1 text-base-content/70 text-sm">{date.description}</p>}
      </div>
    </div>
  );
}

export default async function AdminImportantDatesPage() {
  const { orgId, profileId, role } = await requireAdminContext();
  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // requireAdminContext() above admitted the caller, delegates included: that is the gate result.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <PageHeader title="Important dates" subtitle="Key camp dates and deadlines" />
        <AdminScopeUnavailable scope={scope} action="/admin/important-dates" feature="important dates" />
      </div>
    );
  }
  // One event's dates, or the annual year's dates that belong to no event.
  const scopeCondition =
    scope.kind === "event"
      ? eq(importantDates.eventId, scope.event.id)
      : and(eq(importantDates.year, scope.year), isNull(importantDates.eventId));
  const scopeLabel = scope.kind === "event" ? scope.event.name : String(scope.year);
  const settings = await getCampSettingsMap(orgId);
  // camp_settings.timezone is free-form; guard against an empty/invalid value.
  const campTz = resolveTimeZone(settings.timezone, DEFAULT_CAMP_TZ);
  // An event's dates split by the event's own timezone; the annual path uses the camp's.
  const scopeTz = scope.kind === "event" ? resolveTimeZone(scope.event.timezone, campTz) : campTz;

  const dates: ImportantDate[] = await dbAdmin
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
        scopeCondition,
        eq(importantDates.orgId, orgId),
        or(eq(importantDates.isVisible, true), isNull(importantDates.isVisible)),
      ),
    )
    .orderBy(asc(importantDates.date));

  // "Today" in the scope's timezone so the past/upcoming split is correct near midnight.
  const today = currentDateInTz(scopeTz);
  const { active, upcoming, past } = bucketDates(dates, today);

  return (
    <div className="space-y-6">
      <PageHeader title="Important dates" subtitle={`Key camp dates and deadlines · ${scopeLabel}`} />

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
