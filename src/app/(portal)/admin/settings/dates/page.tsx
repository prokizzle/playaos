import { and, asc, eq } from "drizzle-orm";

import { SectionCard } from "@/components/ui/section-card";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { importantDates } from "@/lib/drizzle/schema/schema";

import { createImportantDate, deleteImportantDate } from "./actions";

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
  };

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Important Dates</h1>

      <div className="card border border-base-300 bg-base-100 shadow-sm">
        <div className="card-body">
          <h2 className="card-title">Add New Date</h2>
          <form
            action={async (fd: FormData) => {
              "use server";
              await createImportantDate(fd);
            }}
            className="grid gap-4 md:grid-cols-5"
          >
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="title">
                Title
              </label>
              <input id="title" name="title" required className="input input-bordered w-full" />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="date">
                Date
              </label>
              <input id="date" name="date" type="date" required className="input input-bordered w-full" />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="category">
                Category
              </label>
              <select name="category" defaultValue="event" className="select select-bordered w-full">
                <option value="dues">Dues</option>
                <option value="documents">Documents</option>
                <option value="tickets">Tickets</option>
                <option value="event">Event</option>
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
                className="input input-bordered w-full"
              />
            </fieldset>
            <div className="flex items-end">
              <button type="submit" className="btn btn-primary">
                Add
              </button>
            </div>
            <fieldset className="fieldset md:col-span-5">
              <label className="fieldset-legend" htmlFor="description">
                Description (optional)
              </label>
              <input id="description" name="description" className="input input-bordered w-full" />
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
                <th>Reminders</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {dates.map((d) => (
                <tr key={d.id}>
                  <td>
                    {new Date(d.date).toLocaleDateString("en-US", {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                    })}
                  </td>
                  <td>
                    <div>
                      <p className="font-medium">{d.title}</p>
                      {d.description && <p className="text-base-content/60 text-sm">{d.description}</p>}
                    </div>
                  </td>
                  <td>
                    <span className={`badge ${categoryColors[d.category ?? "event"] || "badge-outline"}`}>
                      {d.category ?? "event"}
                    </span>
                  </td>
                  <td className="text-base-content/60 text-sm">{d.notifyDaysBefore?.join(", ") || "-"} days</td>
                  <td>
                    <form
                      action={async () => {
                        "use server";
                        await deleteImportantDate(d.id);
                      }}
                    >
                      <button type="submit" className="btn btn-error btn-sm">
                        Delete
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}
