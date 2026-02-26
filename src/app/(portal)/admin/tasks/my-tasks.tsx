import { TaskCheckbox } from "./task-checkbox";

interface Task {
  id: string;
  title: string;
  description: string | null;
  phase: string;
  priority: string;
  team: string;
  status: string;
  due_date: string | null;
  estimated_duration_hours: number | null;
}

interface MyTasksProps {
  tasks: Task[];
  phaseLabels: Record<string, string>;
  priorityColors: Record<string, string>;
  teamLabels: Record<string, string>;
  toggleAction: (formData: FormData) => Promise<void>;
}

export function MyTasks({ tasks, phaseLabels, priorityColors, teamLabels, toggleAction }: MyTasksProps) {
  const incompleteTasks = tasks.filter((t) => t.status !== "completed" && t.status !== "cancelled");
  const completedTasks = tasks.filter((t) => t.status === "completed");

  if (tasks.length === 0) {
    return (
      <div className="card border bg-base-100">
        <div className="card-body">
          <h2 className="card-title">My Tasks</h2>
          <p className="text-base-content/60">No tasks assigned to you yet.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="card border bg-base-100">
      <div className="card-body">
        <h2 className="card-title">My Tasks</h2>
        <p className="mb-4 text-base-content/60 text-sm">
          {incompleteTasks.length} to do, {completedTasks.length} completed
        </p>

        {/* Incomplete Tasks */}
        <div className="space-y-2">
          {incompleteTasks.map((task) => (
            <div
              key={task.id}
              className="flex items-start gap-3 rounded-lg border bg-base-50 p-3 transition-colors hover:bg-base-100"
            >
              <TaskCheckbox taskId={task.id} isCompleted={false} toggleAction={toggleAction} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{task.title}</span>
                  <span className={`badge badge-xs ${priorityColors[task.priority] || ""}`}>{task.priority}</span>
                  {task.status === "blocked" && <span className="badge badge-xs badge-error">blocked</span>}
                  {task.status === "in_progress" && <span className="badge badge-xs badge-info">in progress</span>}
                </div>
                {task.description && <p className="truncate text-base-content/60 text-sm">{task.description}</p>}
                <div className="mt-1 flex items-center gap-2 text-base-content/60 text-xs">
                  <span>{phaseLabels[task.phase]}</span>
                  <span>•</span>
                  <span>{teamLabels[task.team]}</span>
                  {task.due_date && (
                    <>
                      <span>•</span>
                      <span>Due: {task.due_date}</span>
                    </>
                  )}
                  {task.estimated_duration_hours && (
                    <>
                      <span>•</span>
                      <span>{task.estimated_duration_hours}h</span>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Completed Tasks (collapsible) */}
        {completedTasks.length > 0 && (
          <details className="mt-4">
            <summary className="cursor-pointer text-base-content/60 text-sm hover:text-base-content">
              Show {completedTasks.length} completed task{completedTasks.length !== 1 ? "s" : ""}
            </summary>
            <div className="mt-2 space-y-2">
              {completedTasks.map((task) => (
                <div key={task.id} className="flex items-start gap-3 rounded-lg border bg-base-50 p-3 opacity-60">
                  <TaskCheckbox taskId={task.id} isCompleted={true} toggleAction={toggleAction} />
                  <div className="min-w-0 flex-1">
                    <span className="font-medium line-through">{task.title}</span>
                    <div className="mt-1 flex items-center gap-2 text-base-content/60 text-xs">
                      <span>{phaseLabels[task.phase]}</span>
                      <span>•</span>
                      <span>{teamLabels[task.team]}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
