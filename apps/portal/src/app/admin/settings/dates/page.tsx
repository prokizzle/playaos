import { headers } from "next/headers";

import { dbAdmin } from "@playa-os/db/client";
import { importantDates } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getOrCreateCalendarFeedToken } from "@playa-os/portal-data/calendar/feed-token";
import { Button, Card, Field, Input, PageHeader, Select } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";

import { createImportantDate, deleteImportantDate, regenerateCalendarFeed, updateImportantDate } from "./actions";
import { DateRow } from "./date-row";

export default async function AdminDatesPage() {
  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  const feedToken = await getOrCreateCalendarFeedToken(orgId);
  const headerStore = await headers();
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host") ?? "";
  const feedPath = `/api/calendar/${feedToken}.ics`;
  const httpsUrl = `https://${host}${feedPath}`;
  const webcalUrl = `webcal://${host}${feedPath}`;

  const dates = await dbAdmin
    .select()
    .from(importantDates)
    .where(and(eq(importantDates.year, year), eq(importantDates.orgId, orgId)))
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

      {host && (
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
      )}

      <Card>
        {/* Title rendered inline as `card-title` (original DaisyUI pattern)
            rather than via Card's `title` prop — preserves the in-body
            heading layout vs the Card's header-band variant used on the
            list cards below. */}
        <h2 className="card-title">Add New Date</h2>
        <form
          action={async (fd: FormData) => {
            "use server";
            await createImportantDate(fd);
          }}
          className="grid gap-4 md:grid-cols-4"
        >
          <Field htmlFor="title" label="Title">
            <Input id="title" name="title" required />
          </Field>
          <Field htmlFor="date" label="Start Date">
            <Input id="date" name="date" type="date" required />
          </Field>
          <Field htmlFor="end_date" label="End Date (optional)">
            <Input id="end_date" name="end_date" type="date" />
          </Field>
          <Field htmlFor="category" label="Category">
            <Select id="category" name="category" defaultValue="event">
              <option value="dues">Dues</option>
              <option value="documents">Documents</option>
              <option value="tickets">Tickets</option>
              <option value="event">Event</option>
              <option value="other">Other</option>
              <option value="system">System</option>
            </Select>
          </Field>
          <Field htmlFor="notify_days" label="Remind (days before)">
            <Input id="notify_days" name="notify_days" placeholder="7, 3, 1" />
          </Field>
          {/* Checkbox keeps DaisyUI styling inline — Field+Checkbox is a
              molecule for a future PR (the layout is sufficiently different
              from a labeled input that wedging it into Field would distort
              the API). */}
          <fieldset className="fieldset">
            <label className="flex cursor-pointer items-center gap-2 pt-6">
              <input
                type="checkbox"
                name="is_visible_checked"
                value="true"
                defaultChecked
                className="checkbox checkbox-sm"
              />
              <span className="text-sm">Visible to members</span>
            </label>
          </fieldset>
          <div className="flex items-end">
            <Button type="submit">Add</Button>
          </div>
          <Field htmlFor="description" label="Description (optional)" className="md:col-span-4">
            <Input id="description" name="description" />
          </Field>
        </form>
      </Card>

      <Card title="Current Year Dates" noPadding>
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
            <tbody>
              {manualDates.map((d) => (
                <DateRow
                  key={d.id}
                  date={d}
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
              <tbody>
                {systemDates.map((d) => (
                  <DateRow
                    key={d.id}
                    date={d}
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
