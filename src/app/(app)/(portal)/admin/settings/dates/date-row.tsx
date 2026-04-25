"use client";

import { useState } from "react";

interface DateRowProps {
  date: {
    id: string;
    title: string;
    description: string | null;
    date: string;
    endDate: string | null;
    category: string | null;
    isVisible: boolean | null;
    notifyDaysBefore: number[] | null;
  };
  actions: {
    update: (id: string, formData: FormData) => Promise<{ success?: boolean; error?: string }>;
    delete: (id: string) => Promise<{ success?: boolean; error?: string }>;
  };
  categoryColors: Record<string, string>;
}

export function DateRow({ date, actions, categoryColors }: DateRowProps) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Append T00:00:00 to avoid UTC parsing shifting the date by a day in US timezones
  const formatSingleDate = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    });

  const formattedDate = date.endDate
    ? `${formatSingleDate(date.date)} – ${formatSingleDate(date.endDate)}`
    : formatSingleDate(date.date);

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const formData = new FormData(e.currentTarget);
    const result = await actions.update(date.id, formData);
    setSaving(false);
    if (result?.error) {
      setError(result.error);
    } else {
      setEditing(false);
    }
  }

  async function handleDelete() {
    if (!confirm(`Delete "${date.title}"?`)) return;
    setDeleting(true);
    setError(null);
    const result = await actions.delete(date.id);
    setDeleting(false);
    if (result?.error) {
      setError(result.error);
    }
  }

  if (editing) {
    return (
      <tr>
        <td colSpan={6}>
          <form onSubmit={handleSave} className="flex flex-wrap items-end gap-3 py-2">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={`date-${date.id}`}>
                Date
              </label>
              <input
                id={`date-${date.id}`}
                name="date"
                type="date"
                required
                defaultValue={date.date}
                className="input input-bordered input-sm w-40 bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={`end-date-${date.id}`}>
                End Date
              </label>
              <input
                id={`end-date-${date.id}`}
                name="end_date"
                type="date"
                defaultValue={date.endDate ?? ""}
                className="input input-bordered input-sm w-40 bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset min-w-40 flex-1">
              <label className="fieldset-legend" htmlFor={`title-${date.id}`}>
                Title
              </label>
              <input
                id={`title-${date.id}`}
                name="title"
                required
                defaultValue={date.title}
                className="input input-bordered input-sm w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset min-w-40 flex-1">
              <label className="fieldset-legend" htmlFor={`description-${date.id}`}>
                Description
              </label>
              <input
                id={`description-${date.id}`}
                name="description"
                defaultValue={date.description ?? ""}
                className="input input-bordered input-sm w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={`category-${date.id}`}>
                Category
              </label>
              <select
                id={`category-${date.id}`}
                name="category"
                defaultValue={date.category ?? "event"}
                className="select select-bordered select-sm bg-base-200"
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
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  name="is_visible_checked"
                  value="true"
                  defaultChecked={date.isVisible ?? true}
                  className="checkbox checkbox-sm"
                />
                <span className="text-sm">Visible</span>
              </label>
            </fieldset>
            <div className="flex items-end gap-2 pb-1">
              <button type="submit" disabled={saving} className="btn btn-primary btn-sm">
                {saving ? "Saving…" : "Save"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setError(null);
                }}
                className="btn btn-ghost btn-sm"
              >
                Cancel
              </button>
            </div>
            {error && <p className="w-full text-error text-sm">{error}</p>}
          </form>
        </td>
      </tr>
    );
  }

  return (
    <tr>
      <td className="whitespace-nowrap">{formattedDate}</td>
      <td>
        <div>
          <p className="font-medium">{date.title}</p>
          {date.description && <p className="text-base-content/60 text-sm">{date.description}</p>}
        </div>
      </td>
      <td>
        <span className={`badge ${categoryColors[date.category ?? "event"] || "badge-outline"}`}>
          {date.category ?? "event"}
        </span>
      </td>
      <td>
        {(date.isVisible ?? true) ? (
          <span className="badge badge-sm badge-success">Yes</span>
        ) : (
          <span className="badge badge-sm badge-ghost">No</span>
        )}
      </td>
      <td className="text-base-content/60 text-sm">{date.notifyDaysBefore?.join(", ") || "-"} days</td>
      <td>
        <div className="flex gap-2">
          <button type="button" onClick={() => setEditing(true)} className="btn btn-ghost btn-sm">
            Edit
          </button>
          <button type="button" onClick={handleDelete} disabled={deleting} className="btn btn-error btn-sm">
            {deleting ? "…" : "Delete"}
          </button>
        </div>
        {error && <p className="mt-1 text-error text-xs">{error}</p>}
      </td>
    </tr>
  );
}
