"use client";

import { useState } from "react";

interface Admin {
  id: string;
  name: string;
}

interface TaskFormProps {
  phases: readonly string[];
  phaseLabels: Record<string, string>;
  priorities: readonly string[];
  priorityLabels?: Record<string, string>;
  teams: readonly string[];
  teamLabels: Record<string, string>;
  admins: Admin[];
  createAction: (formData: FormData) => Promise<unknown>;
}

export function TaskForm({
  phases,
  phaseLabels,
  priorities,
  priorityLabels,
  teams,
  teamLabels,
  admins,
  createAction,
}: TaskFormProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(formData: FormData) {
    setIsPending(true);
    try {
      await createAction(formData);
      setIsExpanded(false);
    } finally {
      setIsPending(false);
    }
  }

  if (!isExpanded) {
    return (
      <button type="button" className="btn btn-primary" onClick={() => setIsExpanded(true)}>
        + Add Task
      </button>
    );
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="border-base-300 border-b p-6">
        <h2 className="font-semibold text-lg">Add Task</h2>
      </div>
      <div className="p-6">
        <form action={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <fieldset className="fieldset md:col-span-2">
              <label className="fieldset-legend" htmlFor="task-title">
                Task Title *
              </label>
              <input
                id="task-title"
                type="text"
                name="title"
                required
                placeholder="e.g., Set up generator"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="task-phase">
                Phase *
              </label>
              <select id="task-phase" name="phase" required className="select select-bordered w-full bg-base-200">
                {phases.map((p) => (
                  <option key={p} value={p}>
                    {phaseLabels[p]}
                  </option>
                ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="task-team">
                Team *
              </label>
              <select id="task-team" name="team" required className="select select-bordered w-full bg-base-200">
                {teams.map((t) => (
                  <option key={t} value={t}>
                    {teamLabels[t]}
                  </option>
                ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="task-priority">
                Priority *
              </label>
              <select
                id="task-priority"
                name="priority"
                required
                defaultValue="medium"
                className="select select-bordered w-full bg-base-200"
              >
                {priorities.map((p) => (
                  <option key={p} value={p}>
                    {priorityLabels?.[p] ?? p.charAt(0).toUpperCase() + p.slice(1)}
                  </option>
                ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="task-assignee">
                Assignee
              </label>
              <select id="task-assignee" name="assigneeId" className="select select-bordered w-full bg-base-200">
                <option value="">Unassigned</option>
                {admins.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="task-estimated-hours">
                Est. Hours
              </label>
              <input
                id="task-estimated-hours"
                type="number"
                name="estimatedHours"
                step="0.5"
                min="0"
                placeholder="e.g., 2"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="task-due-date">
                Due Date
              </label>
              <input
                id="task-due-date"
                type="date"
                name="dueDate"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
          </div>

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="task-description">
              Description
            </label>
            <textarea
              id="task-description"
              name="description"
              placeholder="Detailed task description..."
              className="textarea textarea-bordered w-full bg-base-200"
              rows={3}
            />
          </fieldset>

          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={isPending}>
              {isPending ? "Adding..." : "Add Task"}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setIsExpanded(false)}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
