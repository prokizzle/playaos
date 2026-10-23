import { Lock } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

import { createImportantDate, deleteImportantDate, updateImportantDate } from "./actions";
import { EditDateRow } from "./edit-date-row";

export default async function AdminDatesPage() {
  const dates = await (await requirePlayaosAdmin()).importantDates.adminList();

  const systemDates = dates?.filter((d) => d.is_system) ?? [];
  const customDates = dates?.filter((d) => !d.is_system) ?? [];

  const actions = { updateImportantDate, deleteImportantDate };

  return (
    <div className="space-y-6">
      <PageHeader title="Important Dates" />

      {/* System dates */}
      {systemDates.length > 0 && (
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Lock className="h-5 w-5 text-base-content/40" />
              Event Dates
            </h2>
            <p className="text-base-content/60 text-sm">
              These dates drive headcount views, shift eligibility, and meal planning. Dates and details can be edited,
              but they can&apos;t be deleted.
            </p>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Title</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {systemDates.map((d) => (
                    <EditDateRow key={d.id} date={d} actions={actions} showCategory={false} />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Add new date form */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Add New Date</h2>
          <form action={createImportantDate} className="grid gap-4 md:grid-cols-5">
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
              <select name="category" defaultValue="event" className="select select-bordered w-full bg-base-200">
                <option value="dues">Dues</option>
                <option value="documents">Documents</option>
                <option value="tickets">Tickets</option>
                <option value="event">Event</option>
                <option value="other">Other</option>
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
            <fieldset className="fieldset md:col-span-4">
              <label className="fieldset-legend" htmlFor="description">
                Description (optional)
              </label>
              <input id="description" name="description" className="input input-bordered w-full bg-base-200" />
            </fieldset>
            <div className="flex items-end">
              <button type="submit" className="btn btn-primary w-full">
                Add
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Custom dates table */}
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
            {customDates.map((d) => (
              <EditDateRow key={d.id} date={d} actions={actions} showCategory />
            ))}
            {customDates.length === 0 && (
              <tr>
                <td colSpan={5} className="text-center text-base-content/60">
                  No custom dates added yet
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
