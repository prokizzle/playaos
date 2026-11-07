"use client";

import { Button, Checkbox, EditableRow, Field, Input, Select } from "@playaos/ui-kit";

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
  /** The scope the page rendered (ADR-132); every write is re-authorized against it. */
  scopeToken: string;
  actions: {
    update: (scopeToken: string, id: string, formData: FormData) => Promise<{ success?: boolean; error?: string }>;
    delete: (scopeToken: string, id: string) => Promise<{ success?: boolean; error?: string }>;
  };
  categoryColors: Record<string, string>;
}

export function DateRow({ date, scopeToken, actions, categoryColors }: DateRowProps) {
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

  return (
    <EditableRow
      actions={{
        update: (formData) => actions.update(scopeToken, date.id, formData),
        // Wrap delete with a native confirm so a misclick doesn't drop the row.
        // The kit's EditableRow doesn't ship a confirmation primitive — that's
        // a future Dialog primitive's job.
        // Return `undefined` (not `{}`) on cancel so the molecule treats it as
        // a no-op and preserves any prior `deleteError` for context.
        delete: async () => {
          if (!confirm(`Delete "${date.title}"?`)) return undefined;
          return actions.delete(scopeToken, date.id);
        },
      }}
      display={({ startEdit, deleteState }) => (
        <>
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
              <Button type="button" variant="ghost" size="sm" onClick={startEdit}>
                Edit
              </Button>
              <Button
                type="button"
                variant="error"
                size="sm"
                loading={deleteState?.isPending}
                loadingLabel="Deleting…"
                onClick={deleteState?.run}
              >
                Delete
              </Button>
            </div>
            {deleteState?.error && (
              <p role="alert" className="mt-1 text-error text-xs">
                {deleteState.error}
              </p>
            )}
          </td>
        </>
      )}
      edit={({ saveState, cancel }) => (
        <td colSpan={6}>
          <form onSubmit={saveState.onSubmit} className="flex flex-wrap items-end gap-3 py-2">
            <Field htmlFor={`date-${date.id}`} label="Date">
              <Input
                id={`date-${date.id}`}
                name="date"
                type="date"
                inputSize="sm"
                required
                defaultValue={date.date}
                className="w-40"
              />
            </Field>
            <Field htmlFor={`end-date-${date.id}`} label="End Date">
              <Input
                id={`end-date-${date.id}`}
                name="end_date"
                type="date"
                inputSize="sm"
                defaultValue={date.endDate ?? ""}
                className="w-40"
              />
            </Field>
            <Field htmlFor={`title-${date.id}`} label="Title" className="min-w-40 flex-1">
              <Input id={`title-${date.id}`} name="title" inputSize="sm" required defaultValue={date.title} />
            </Field>
            <Field htmlFor={`description-${date.id}`} label="Description" className="min-w-40 flex-1">
              <Input
                id={`description-${date.id}`}
                name="description"
                inputSize="sm"
                defaultValue={date.description ?? ""}
              />
            </Field>
            <Field htmlFor={`category-${date.id}`} label="Category">
              <Select
                id={`category-${date.id}`}
                name="category"
                selectSize="sm"
                defaultValue={date.category ?? "event"}
                className="w-auto"
              >
                <option value="dues">Dues</option>
                <option value="documents">Documents</option>
                <option value="tickets">Tickets</option>
                <option value="event">Event</option>
                <option value="other">Other</option>
                <option value="system">System</option>
              </Select>
            </Field>
            <Checkbox
              name="is_visible_checked"
              value="true"
              label="Visible"
              size="sm"
              defaultChecked={date.isVisible ?? true}
              textClassName="text-sm"
            />
            <div className="flex items-end gap-2 pb-1">
              <Button type="submit" size="sm" loading={saveState.isPending} loadingLabel="Saving…">
                Save
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={cancel}>
                Cancel
              </Button>
            </div>
            {saveState.error && (
              <p role="alert" className="w-full text-error text-sm">
                {saveState.error}
              </p>
            )}
          </form>
        </td>
      )}
    />
  );
}
