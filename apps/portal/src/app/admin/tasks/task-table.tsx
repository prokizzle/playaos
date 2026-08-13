"use client";

import { useState } from "react";

import { Button } from "@playaos/ui-kit";

import { TaskAssigneeSelect } from "./task-assignee-select";
import { TaskCheckbox } from "./task-checkbox";
import type { TaskData } from "./task-detail-modal";
import { TaskDetailModal } from "./task-detail-modal";
import { TaskStatusSelect } from "./task-status-select";

interface Admin {
  id: string;
  name: string;
}

interface TaskRow {
  id: string;
  title: string;
  description: string | null;
  notes: string | null;
  phase: string;
  priority: string;
  status: string;
  team: string;
  dueDate: string | null;
  estimatedDurationHours: string | null;
  assigneeId: string | null;
  assignee: { id: string; name: string | null } | null;
  isBlocked?: boolean;
}

interface TaskTableProps {
  tasks: TaskRow[];
  completedSlug: string;
  admins: Admin[];
  phases: readonly string[];
  phaseLabels: Record<string, string>;
  priorities: readonly string[];
  priorityColors: Record<string, string>;
  statuses: readonly string[];
  statusLabels: Record<string, string>;
  statusColors: Record<string, string>;
  teams: readonly string[];
  teamLabels: Record<string, string>;
  toggleAction: (formData: FormData) => Promise<unknown>;
  updateTaskAction: (formData: FormData) => Promise<unknown>;
  updateStatusAction: (formData: FormData) => Promise<unknown>;
  updateAssigneeAction: (formData: FormData) => Promise<unknown>;
  deleteTaskAction: (formData: FormData) => Promise<unknown>;
}

export function TaskTable({
  tasks,
  completedSlug,
  admins,
  phases,
  phaseLabels,
  priorities,
  priorityColors,
  statuses,
  statusLabels,
  statusColors,
  teams,
  teamLabels,
  toggleAction,
  updateTaskAction,
  updateStatusAction,
  updateAssigneeAction,
  deleteTaskAction,
}: TaskTableProps) {
  const [selectedTask, setSelectedTask] = useState<TaskData | null>(null);

  function openTask(task: TaskRow) {
    setSelectedTask({
      id: task.id,
      title: task.title,
      description: task.description,
      notes: task.notes,
      phase: task.phase,
      priority: task.priority,
      status: task.status,
      team: task.team,
      due_date: task.dueDate,
      estimated_duration_hours: task.estimatedDurationHours ? Number(task.estimatedDurationHours) : null,
      assignee_id: task.assigneeId,
      assigneeName: task.assignee?.name ?? null,
    });
  }

  return (
    <>
      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th className="w-10" />
              <th>Task</th>
              <th>Phase</th>
              <th>Team</th>
              <th>Priority</th>
              <th>Assignee</th>
              <th>Due</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((task) => (
              <tr
                key={task.id}
                className={`cursor-pointer hover:bg-base-200/50 ${task.status === completedSlug ? "opacity-60" : ""}`}
                onClick={() => openTask(task)}
              >
                <td onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                  <TaskCheckbox
                    taskId={task.id}
                    isCompleted={task.status === completedSlug}
                    toggleAction={toggleAction}
                  />
                </td>
                <td>
                  <button
                    type="button"
                    className="text-left font-medium hover:underline focus:outline-none focus-visible:ring"
                    onClick={(event) => {
                      event.stopPropagation();
                      openTask(task);
                    }}
                  >
                    {task.title}
                  </button>
                  {task.isBlocked && <span className="badge badge-error badge-sm ml-2">blocked</span>}
                  {task.description && (
                    <div className="max-w-xs truncate text-base-content/60 text-sm">{task.description}</div>
                  )}
                  {task.estimatedDurationHours && (
                    <div className="text-base-content/60 text-xs">Est: {task.estimatedDurationHours}h</div>
                  )}
                </td>
                <td>
                  <span className="badge badge-outline">{phaseLabels[task.phase]}</span>
                </td>
                <td className="text-sm">{teamLabels[task.team]}</td>
                <td>
                  <span className={`badge ${priorityColors[task.priority] || ""}`}>{task.priority}</span>
                </td>
                <td onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                  <TaskAssigneeSelect
                    taskId={task.id}
                    currentAssigneeId={task.assigneeId}
                    admins={admins}
                    updateAction={updateAssigneeAction}
                  />
                </td>
                <td className="text-sm">{task.dueDate || "-"}</td>
                <td onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                  <TaskStatusSelect
                    taskId={task.id}
                    currentStatus={task.status}
                    statusColors={statusColors}
                    statuses={statuses}
                    statusLabels={statusLabels}
                    updateAction={updateStatusAction}
                  />
                </td>
                <td onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => openTask(task)}
                      aria-label="Edit task"
                      title="Edit task"
                    >
                      <svg
                        aria-hidden="true"
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-4 w-4"
                        viewBox="0 0 20 20"
                        fill="currentColor"
                      >
                        <path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z" />
                      </svg>
                    </Button>
                    <form
                      action={async (formData) => {
                        await deleteTaskAction(formData);
                      }}
                    >
                      <input type="hidden" name="taskId" value={task.id} />
                      <Button
                        variant="ghost"
                        size="xs"
                        className="text-error"
                        type="submit"
                        aria-label="Delete task"
                        title="Delete task"
                      >
                        <svg
                          aria-hidden="true"
                          xmlns="http://www.w3.org/2000/svg"
                          className="h-4 w-4"
                          viewBox="0 0 20 20"
                          fill="currentColor"
                        >
                          <path
                            fillRule="evenodd"
                            d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z"
                            clipRule="evenodd"
                          />
                        </svg>
                      </Button>
                    </form>
                  </div>
                </td>
              </tr>
            ))}
            {tasks.length === 0 && (
              <tr>
                <td colSpan={9} className="py-8 text-center text-base-content/60">
                  No tasks found
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {selectedTask && (
        <TaskDetailModal
          task={selectedTask}
          phases={phases}
          phaseLabels={phaseLabels}
          priorities={priorities}
          statuses={statuses}
          statusLabels={statusLabels}
          teams={teams}
          teamLabels={teamLabels}
          admins={admins}
          updateAction={updateTaskAction}
          onClose={() => setSelectedTask(null)}
        />
      )}
    </>
  );
}
