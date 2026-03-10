"use client";

interface Admin {
  id: string;
  name: string;
}

interface TaskAssigneeSelectProps {
  taskId: string;
  currentAssigneeId: string | null;
  admins: Admin[];
  updateAction: (formData: FormData) => Promise<void>;
}

export function TaskAssigneeSelect({ taskId, currentAssigneeId, admins, updateAction }: TaskAssigneeSelectProps) {
  return (
    <form action={updateAction} className="inline">
      <input type="hidden" name="taskId" value={taskId} />
      <select
        name="assigneeId"
        defaultValue={currentAssigneeId || ""}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="select select-xs select-bordered"
      >
        <option value="">Unassigned</option>
        {admins.map((admin) => (
          <option key={admin.id} value={admin.id}>
            {admin.name}
          </option>
        ))}
      </select>
    </form>
  );
}
