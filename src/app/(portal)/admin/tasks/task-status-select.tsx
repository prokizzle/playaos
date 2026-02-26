"use client";

import { getAllowedTaskStatuses } from "@/lib/contracts/tasks";

interface TaskStatusSelectProps {
  taskId: string;
  currentStatus: string;
  statusColors: Record<string, string>;
  statuses: readonly string[];
  statusLabels: Record<string, string>;
  updateAction: (formData: FormData) => Promise<void>;
}

export function TaskStatusSelect({
  taskId,
  currentStatus,
  statusColors,
  statuses,
  statusLabels,
  updateAction,
}: TaskStatusSelectProps) {
  const allowedStatuses = getAllowedTaskStatuses(currentStatus, statuses);

  return (
    <form action={updateAction} className="inline">
      <input type="hidden" name="taskId" value={taskId} />
      <select
        name="status"
        defaultValue={currentStatus}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className={`select select-xs ${statusColors[currentStatus] || ""}`}
      >
        {allowedStatuses.map((s) => (
          <option key={s} value={s}>
            {statusLabels[s] || s}
          </option>
        ))}
      </select>
    </form>
  );
}
