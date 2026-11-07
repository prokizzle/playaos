import { headers } from "next/headers";

import { dbAdmin } from "@playa-os/db/client";
import { importantDates } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getOrCreateCalendarFeedToken } from "@playa-os/portal-data/calendar/feed-token";
import { Button, Card, Field, Input, PageHeader } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import { createImportantDate, deleteImportantDate, regenerateCalendarFeed, updateImportantDate } from "./actions";
import { AddDateForm } from "./add-date-form";
import { DateRow } from "./date-row";
import { dateScopeCondition } from "./dates-scope";

export default async function AdminDatesPage() {
  const { orgId, profileId, role } = await requireAdminContext();
  // The calendar feed subscription is org-wide, not scoped to the selected event, so it renders
  // even when no event or year can be shown.
  const feedToken = await getOrCreateCalendarFeedToken(orgId);
  const headerStore = await headers();
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host") ?? "";
  const feedPath = `/api/calendar/${feedToken}.ics`;
  const httpsUrl = `https://${host}${feedPath}`;
  const webcalUrl = `webcal://${host}${feedPath}`;
  const feed = host && (
    <Card title="Calendar subscription">
      <p className="text-sm text-base-content/70">
        Members can subscribe to this camp's important dates in their calendar app — new and changed dates show up
        automatically. Share this link or add a Subscribe button to your site. Regenerating the link revokes the old
        one.
      </p>
      <Field htmlFor="calendar-feed-url" label="Feed URL">
        <Input id="calendar-feed-url" readOnly defaultValue={httpsUrl} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <a className="btn btn-primary btn-sm" href={webcalUrl}>
          Subscribe
        </a>
        <form
          action={async () => {
            "use server";
            await regenerateCalendarFeed();
          }}
        >
          <Button type="submit">Regenerate link</Button>
        </form>
      </div>
    </Card>
  );

  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // gate: requireAdminContext() above admitted the caller, delegates included.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <PageHeader title="Important Dates" />
        {feed}
        <AdminScopeUnavailable scope={scope} action="/admin/settings/dates" feature="important dates" />
      </div>
    );
  }
  const scopeToken = eventScopeToken(scope);
  const scopeLabel = scope.kind === "event" ? scope.event.name : String(scope.year);

  const dates = await dbAdmin
    .select()
    .from(importantDates)
    .where(and(dateScopeCondition(orgId, scope), eq(importantDates.orgId, orgId)))
    .orderBy(asc(importantDates.date));

  const categoryColors: Record<string, string> = {
    dues: "badge-primary",
    documents: "badge-secondary",
    tickets: "badge-error",
    event: "badge-outline",
    other: "badge-ghost",
    system: "badge-warning",
  };

  const manualDates = dates.filter((d) => d.category !== "system");
  const systemDates = dates.filter((d) => d.category === "system");

  return (
    <div className="space-y-6">
      <PageHeader title="Important Dates" />

      {feed}

      <Card>
        {/* Title rendered inline as `card-title` (original DaisyUI pattern)
            rather than via Card's `title` prop — preserves the in-body
            heading layout vs the Card's header-band variant used on the
            list cards below. */}
        <h2 className="card-title">Add New Date</h2>
        {/* Keyed by scope: an unsent draft must not carry over when the admin switches events. */}
        <AddDateForm key={scopeToken} create={createImportantDate.bind(null, scopeToken)} />
      </Card>

      <Card title={`Dates for ${scopeLabel}`} noPadding>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Title</th>
                <th>Category</th>
                <th>Visible</th>
                <th>Reminders</th>
                <th>Actions</th>
              </tr>
            </thead>
            {/* Keyed by the rendered scope so row edit state never carries across events. */}
            <tbody key={scopeToken}>
              {manualDates.map((d) => (
                <DateRow
                  key={d.id}
                  date={d}
                  scopeToken={scopeToken}
                  categoryColors={categoryColors}
                  actions={{ update: updateImportantDate, delete: deleteImportantDate }}
                />
              ))}
              {manualDates.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center text-base-content/60">
                    No dates added yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {systemDates.length > 0 && (
        <Card title="System-managed Dates" noPadding>
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Title</th>
                  <th>Category</th>
                  <th>Visible</th>
                  <th>Reminders</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody key={scopeToken}>
                {systemDates.map((d) => (
                  <DateRow
                    key={d.id}
                    date={d}
                    scopeToken={scopeToken}
                    categoryColors={categoryColors}
                    actions={{ update: updateImportantDate, delete: deleteImportantDate }}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
