"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { getAllowedTaskStatuses } from "@playa-os/portal-data/contracts/tasks";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";

interface Admin {
  id: string;
  name: string;
}

export interface TaskData {
  id: string;
  title: string;
  description: string | null;
  notes: string | null;
  phase: string;
  priority: string;
  status: string;
  team: string;
  due_date: string | null;
  estimated_duration_hours: number | null;
  assignee_id: string | null;
  assigneeName: string | null;
}

interface TaskDetailModalProps {
  task: TaskData | null;
  phases: readonly string[];
  phaseLabels: Record<string, string>;
  priorities: readonly string[];
  statuses: readonly string[];
  statusLabels: Record<string, string>;
  teams: readonly string[];
  teamLabels: Record<string, string>;
  admins: Admin[];
  updateAction: (formData: FormData) => Promise<unknown>;
  onClose: () => void;
}

export function TaskDetailModal({
  task,
  phases,
  phaseLabels,
  priorities,
  statuses,
  statusLabels,
  teams,
  teamLabels,
  admins,
  updateAction,
  onClose,
}: TaskDetailModalProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }, []);

  if (!task) return null;

  const allowedStatuses = getAllowedTaskStatuses(task.status, statuses);

  function handleSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      try {
        await updateAction(formData);
        setIsEditing(false);
      } catch (err) {
        logError(err, { action: "taskDetailModal.update" });
        setError("Failed to save. Please try again.");
      }
    });
  }

  return (
    <dialog ref={dialogRef} className="modal" onClose={onClose} aria-labelledby="task-detail-title">
      <div className="modal-box max-w-2xl">
        {isEditing ? (
          <form action={handleSubmit}>
            <input type="hidden" name="taskId" value={task.id} />
            <h3 id="task-detail-title" className="mb-4 font-bold text-lg">
              Edit Task
            </h3>

            <div className="space-y-4">
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="edit-title">
                  Title *
                </label>
                <input
                  id="edit-title"
                  type="text"
                  name="title"
                  defaultValue={task.title}
                  required
                  className="input input-bordered w-full bg-base-200"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="edit-description">
                  Description
                </label>
                <textarea
                  id="edit-description"
                  name="description"
                  defaultValue={task.description ?? ""}
                  className="textarea textarea-bordered w-full bg-base-200"
                  rows={3}
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="edit-notes">
                  Notes
                </label>
                <textarea
                  id="edit-notes"
                  name="notes"
                  defaultValue={task.notes ?? ""}
                  className="textarea textarea-bordered w-full bg-base-200"
                  rows={4}
                  placeholder="Additional notes, context, or instructions..."
                />
              </fieldset>

              <div className="grid grid-cols-2 gap-4">
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="edit-phase">
                    Phase
                  </label>
                  <select
                    id="edit-phase"
                    name="phase"
                    defaultValue={task.phase}
                    className="select select-bordered w-full bg-base-200"
                  >
                    {phases.map((p) => (
                      <option key={p} value={p}>
                        {phaseLabels[p]}
                      </option>
                    ))}
                  </select>
                </fieldset>

                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="edit-team">
                    Team
                  </label>
                  <select
                    id="edit-team"
                    name="team"
                    defaultValue={task.team}
                    className="select select-bordered w-full bg-base-200"
                  >
                    {teams.map((t) => (
                      <option key={t} value={t}>
                        {teamLabels[t]}
                      </option>
                    ))}
                  </select>
                </fieldset>

                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="edit-priority">
                    Priority
                  </label>
                  <select
                    id="edit-priority"
                    name="priority"
                    defaultValue={task.priority}
                    className="select select-bordered w-full bg-base-200"
                  >
                    {priorities.map((p) => (
                      <option key={p} value={p}>
                        {p.charAt(0).toUpperCase() + p.slice(1)}
                      </option>
                    ))}
                  </select>
                </fieldset>

                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="edit-status">
                    Status
                  </label>
                  <select
                    id="edit-status"
                    name="status"
                    defaultValue={task.status}
                    className="select select-bordered w-full bg-base-200"
                  >
                    {allowedStatuses.map((s) => (
                      <option key={s} value={s}>
                        {statusLabels[s]}
                      </option>
                    ))}
                  </select>
                </fieldset>

                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="edit-assignee">
                    Assignee
                  </label>
                  <select
                    id="edit-assignee"
                    name="assigneeId"
                    defaultValue={task.assignee_id ?? ""}
                    className="select select-bordered w-full bg-base-200"
                  >
                    <option value="">Unassigned</option>
                    {admins.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </fieldset>

                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="edit-due-date">
                    Due Date
                  </label>
                  <input
                    id="edit-due-date"
                    type="date"
                    name="dueDate"
                    defaultValue={task.due_date ?? ""}
                    className="input input-bordered w-full bg-base-200"
                  />
                </fieldset>

                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="edit-hours">
                    Est. Hours
                  </label>
                  <input
                    id="edit-hours"
                    type="number"
                    name="estimatedHours"
                    step="0.5"
                    min="0"
                    defaultValue={task.estimated_duration_hours ?? ""}
                    className="input input-bordered w-full bg-base-200"
                  />
                </fieldset>
              </div>
            </div>

            {error && (
              <div role="alert" className="alert alert-error mt-2">
                <span>{error}</span>
              </div>
            )}

            <div className="modal-action">
              <Button variant="ghost" disabled={isPending} onClick={() => setIsEditing(false)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" loading={isPending}>
                {isPending ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </form>
        ) : (
          <>
            <h3 id="task-detail-title" className="font-bold text-lg">
              {task.title}
            </h3>

            {task.description && (
              <div className="mt-3">
                <p className="font-medium text-base-content/60 text-xs uppercase">Description</p>
                <p className="mt-1 whitespace-pre-wrap text-sm">{task.description}</p>
              </div>
            )}

            {task.notes && (
              <div className="mt-3">
                <p className="font-medium text-base-content/60 text-xs uppercase">Notes</p>
                <p className="mt-1 whitespace-pre-wrap rounded-lg bg-base-200 p-3 text-sm">{task.notes}</p>
              </div>
            )}

            <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div>
                <span className="text-base-content/60">Phase:</span> {phaseLabels[task.phase]}
              </div>
              <div>
                <span className="text-base-content/60">Team:</span> {teamLabels[task.team]}
              </div>
              <div>
                <span className="text-base-content/60">Priority:</span>{" "}
                {task.priority.charAt(0).toUpperCase() + task.priority.slice(1)}
              </div>
              <div>
                <span className="text-base-content/60">Status:</span> {statusLabels[task.status]}
              </div>
              <div>
                <span className="text-base-content/60">Assignee:</span> {task.assigneeName ?? "Unassigned"}
              </div>
              <div>
                <span className="text-base-content/60">Due:</span> {task.due_date ?? "No date"}
              </div>
              {task.estimated_duration_hours != null && (
                <div>
                  <span className="text-base-content/60">Est. Hours:</span> {task.estimated_duration_hours}h
                </div>
              )}
            </div>

            <div className="modal-action">
              <Button variant="ghost" onClick={onClose}>
                Close
              </Button>
              <Button variant="primary" onClick={() => setIsEditing(true)}>
                Edit
              </Button>
            </div>
          </>
        )}
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="button" onClick={onClose}>
          close
        </button>
      </form>
    </dialog>
  );
}
