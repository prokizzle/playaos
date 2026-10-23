"use client";

import { useRef, useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { CATEGORY_COLORS, CATEGORY_LABELS, DATE_CATEGORIES, type DateCategory } from "@/lib/contracts/important-dates";

interface ImportantDate {
  id: string;
  title: string;
  description: string | null;
  date: string;
  end_date: string | null;
  category: string | null;
  notify_days_before: number[] | null;
  is_system: boolean | null;
}

interface EditDateRowActions {
  updateImportantDate: (id: string, formData: FormData) => Promise<void>;
  deleteImportantDate: (id: string) => Promise<void>;
}

function formatDateRange(date: string, endDate: string | null): string {
  const start = new Date(`${date}T00:00:00`);
  const formatted = start.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  if (!endDate) return formatted;
  const end = new Date(`${endDate}T00:00:00`);
  return `${formatted} – ${end.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
}

export function EditDateRow({
  date,
  actions,
  showCategory,
}: {
  date: ImportantDate;
  actions: EditDateRowActions;
  showCategory: boolean;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);

  function handleSave(formData: FormData) {
    startTransition(async () => {
      await actions.updateImportantDate(date.id, formData);
      setIsEditing(false);
      router.refresh();
    });
  }

  function handleDelete() {
    startTransition(async () => {
      await actions.deleteImportantDate(date.id);
      router.refresh();
    });
  }

  if (isEditing) {
    return (
      <tr>
        <td colSpan={showCategory ? 5 : 3}>
          <form ref={formRef} action={handleSave} className="grid gap-3 py-2 md:grid-cols-3">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={`title-${date.id}`}>
                Title
              </label>
              <input
                id={`title-${date.id}`}
                name="title"
                defaultValue={date.title}
                required
                className="input input-bordered input-sm w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={`date-${date.id}`}>
                Start Date
              </label>
              <input
                id={`date-${date.id}`}
                name="date"
                type="date"
                defaultValue={date.date}
                required
                className="input input-bordered input-sm w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={`end_date-${date.id}`}>
                End Date
              </label>
              <input
                id={`end_date-${date.id}`}
                name="end_date"
                type="date"
                defaultValue={date.end_date ?? ""}
                className="input input-bordered input-sm w-full bg-base-200"
              />
            </fieldset>
            {showCategory && (
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={`category-${date.id}`}>
                  Category
                </label>
                <select
                  id={`category-${date.id}`}
                  name="category"
                  defaultValue={date.category ?? "event"}
                  className="select select-bordered select-sm w-full bg-base-200"
                >
                  {DATE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </fieldset>
            )}
            {!showCategory && <input type="hidden" name="category" value={date.category ?? "event"} />}
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={`notify_days-${date.id}`}>
                Remind (days before)
              </label>
              <input
                id={`notify_days-${date.id}`}
                name="notify_days"
                defaultValue={date.notify_days_before?.join(", ") ?? ""}
                placeholder="7, 3, 1"
                className="input input-bordered input-sm w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset md:col-span-full">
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
            <div className="flex items-center gap-2 md:col-span-full">
              <button type="submit" className="btn btn-primary btn-sm" disabled={isPending}>
                {isPending ? "Saving…" : "Save"}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setIsEditing(false)}>
                Cancel
              </button>
            </div>
          </form>
        </td>
      </tr>
    );
  }

  return (
    <tr>
      <td className="whitespace-nowrap">{formatDateRange(date.date, date.end_date ?? null)}</td>
      <td>
        <div>
          <p className="font-medium">{date.title}</p>
          {date.description && <p className="text-base-content/60 text-sm">{date.description}</p>}
        </div>
      </td>
      {showCategory && (
        <>
          <td>
            <span className={`badge ${CATEGORY_COLORS[(date.category ?? "event") as DateCategory] || "badge-outline"}`}>
              {CATEGORY_LABELS[(date.category ?? "event") as DateCategory] || (date.category ?? "event")}
            </span>
          </td>
          <td className="text-base-content/60 text-sm">{date.notify_days_before?.join(", ") || "—"} days</td>
        </>
      )}
      <td>
        <div className="flex gap-2">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setIsEditing(true)}>
            Edit
          </button>
          {!date.is_system && (
            <form action={handleDelete}>
              <button type="submit" className="btn btn-error btn-sm" disabled={isPending}>
                Delete
              </button>
            </form>
          )}
        </div>
      </td>
    </tr>
  );
}
