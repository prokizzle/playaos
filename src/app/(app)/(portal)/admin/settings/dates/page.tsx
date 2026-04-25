import { and, asc, eq } from "drizzle-orm";

import { SectionCard } from "@/components/ui/section-card";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { importantDates } from "@/lib/drizzle/schema/schema";

import { createImportantDate, deleteImportantDate, updateImportantDate } from "./actions";
import { DateRow } from "./date-row";

export default async function AdminDatesPage() {
  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  const dates = await db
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
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Important Dates</h1>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Add New Date</h2>
          <form
            action={async (fd: FormData) => {
              "use server";
              await createImportantDate(fd);
            }}
            className="grid gap-4 md:grid-cols-4"
          >
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="title">
                Title
              </label>
              <input id="title" name="title" required className="input input-bordered w-full bg-base-200" />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="date">
                Start Date
              </label>
              <input id="date" name="date" type="date" required className="input input-bordered w-full bg-base-200" />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="end_date">
                End Date (optional)
              </label>
              <input id="end_date" name="end_date" type="date" className="input input-bordered w-full bg-base-200" />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="category">
                Category
              </label>
              <select
                id="category"
                name="category"
                defaultValue="event"
                className="select select-bordered w-full bg-base-200"
              >
                <option value="dues">Dues</option>
                <option value="documents">Documents</option>
                <option value="tickets">Tickets</option>
                <option value="event">Event</option>
                <option value="other">Other</option>
                <option value="system">System</option>
              </select>
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="notify_days">
                Remind (days before)
              </label>
              <input
                id="notify_days"
                name="notify_days"
                placeholder="7, 3, 1"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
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
              <button type="submit" className="btn btn-primary">
                Add
              </button>
            </div>
            <fieldset className="fieldset md:col-span-4">
              <label className="fieldset-legend" htmlFor="description">
                Description (optional)
              </label>
              <input id="description" name="description" className="input input-bordered w-full bg-base-200" />
            </fieldset>
          </form>
        </div>
      </div>

      <SectionCard title="Current Year Dates" noPadding>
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
      </SectionCard>

      {systemDates.length > 0 && (
        <SectionCard title="System-managed Dates" noPadding>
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
        </SectionCard>
      )}
    </div>
  );
}
