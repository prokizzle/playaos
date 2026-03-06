"use client";

import { useState } from "react";

import { Check, CircleDot, Clock, OctagonAlert, User } from "lucide-react";

export interface ScheduleTask {
  id: string;
  title: string;
  description: string | null;
  phase: string;
  status: string;
  team: string;
  priority: string;
  dueDate: string | null;
  assigneeName: string | null;
  estimatedHours: number | null;
}

interface TaskScheduleGridProps {
  tasks: ScheduleTask[];
  toggleAction: (formData: FormData) => Promise<void>;
}

type Phase = "build_week" | "burn_week" | "strike" | "pre_event";

const DEFAULT_PHASE_TABS: { value: "all" | Phase; label: string }[] = [
  { value: "all", label: "All Phases" },
  { value: "build_week", label: "Build Week" },
  { value: "burn_week", label: "Burn Week" },
  { value: "strike", label: "Strike" },
  { value: "pre_event", label: "Pre-Event" },
];

const STATUS_ICON: Record<string, React.ReactNode> = {
  not_started: <CircleDot className="h-3.5 w-3.5 text-base-content/40" />,
  in_progress: <Clock className="h-3.5 w-3.5 text-info" />,
  completed: <Check className="h-3.5 w-3.5 text-success" />,
  blocked: <OctagonAlert className="h-3.5 w-3.5 text-error" />,
  cancelled: <CircleDot className="h-3.5 w-3.5 text-base-content/20" />,
};

const STATUS_BG: Record<string, string> = {
  not_started: "bg-base-200",
  in_progress: "bg-info/10 border-info/30",
  completed: "bg-success/10 border-success/30",
  blocked: "bg-error/10 border-error/30",
  cancelled: "bg-base-200 opacity-50",
};

const TEAM_LABELS: Record<string, string> = {
  infrastructure: "Infrastructure",
  kitchen: "Kitchen",
  power: "Power",
  water: "Water",
  entertainment: "Entertainment",
  logistics: "Logistics",
  placement: "Placement",
  general: "General",
};

function formatDate(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00`);
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

function formatShortDate(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00`);
  return d.toLocaleDateString("en-US", { weekday: "short", day: "numeric" });
}

export function TaskScheduleGrid({ tasks, toggleAction }: TaskScheduleGridProps) {
  const [activePhase, setActivePhase] = useState<Phase | "all">("all");

  const filtered = activePhase === "all" ? tasks : tasks.filter((t) => t.phase === activePhase);

  // Get unique dates from tasks that have due_date
  const datedTasks = filtered.filter((t) => t.dueDate);
  const undatedTasks = filtered.filter((t) => !t.dueDate);

  const dateSet = new Set(datedTasks.map((t) => t.dueDate as string));
  const dates = [...dateSet].sort();

  // Group tasks by team
  const teams = [...new Set(filtered.map((t) => t.team))].sort();

  // Build lookup: team -> date -> tasks[]
  const grid: Record<string, Record<string, ScheduleTask[]>> = {};
  for (const team of teams) {
    grid[team] = {};
    for (const date of dates) {
      grid[team][date] = datedTasks.filter((t) => t.team === team && t.dueDate === date);
    }
  }

  // Undated tasks by team
  const undatedByTeam: Record<string, ScheduleTask[]> = {};
  for (const task of undatedTasks) {
    if (!undatedByTeam[task.team]) undatedByTeam[task.team] = [];
    undatedByTeam[task.team].push(task);
  }

  // Stats for the active phase
  const totalCount = filtered.length;
  const completedCount = filtered.filter((t) => t.status === "completed").length;
  const unassignedCount = filtered.filter(
    (t) => !t.assigneeName && t.status !== "completed" && t.status !== "cancelled",
  ).length;

  return (
    <div className="space-y-4">
      {/* Phase Tabs */}
      <div role="tablist" className="tabs tabs-bordered">
        {DEFAULT_PHASE_TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            role="tab"
            className={`tab ${activePhase === tab.value ? "tab-active" : ""}`}
            onClick={() => setActivePhase(tab.value)}
          >
            {tab.label}
            <span className="badge badge-sm badge-ghost ml-1.5">
              {tab.value === "all" ? tasks.length : tasks.filter((t) => t.phase === tab.value).length}
            </span>
          </button>
        ))}
      </div>

      {/* Phase Stats */}
      <div className="flex gap-4 text-sm">
        <span>
          <strong>{completedCount}</strong>/{totalCount} completed
        </span>
        {unassignedCount > 0 && (
          <span className="text-warning">
            <User className="mr-0.5 inline h-3.5 w-3.5" />
            {unassignedCount} unassigned
          </span>
        )}
      </div>

      {dates.length === 0 && undatedTasks.length === 0 ? (
        <div className="py-12 text-center text-base-content/60">
          No tasks{" "}
          {activePhase !== "all" ? `for ${DEFAULT_PHASE_TABS.find((t) => t.value === activePhase)?.label}` : ""}
        </div>
      ) : (
        <>
          {/* Daily Grid */}
          {dates.length > 0 && (
            <div className="overflow-x-auto">
              <table className="table-sm table border-separate border-spacing-0">
                <thead>
                  <tr>
                    <th className="sticky left-0 z-10 min-w-[120px] bg-base-100">Team</th>
                    {dates.map((date) => (
                      <th key={date} className="min-w-[140px] text-center">
                        <div className="font-normal text-base-content/50 text-xs">{formatShortDate(date)}</div>
                        <div className="text-xs">{formatDate(date).split(",")[0]}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {teams.map((team) => {
                    const hasAnyDated = dates.some((d) => (grid[team]?.[d]?.length ?? 0) > 0);
                    if (!hasAnyDated) return null;

                    return (
                      <tr key={team}>
                        <td className="sticky left-0 z-10 bg-base-100 align-top font-medium text-sm">
                          {TEAM_LABELS[team] ?? team}
                        </td>
                        {dates.map((date) => {
                          const cellTasks = grid[team]?.[date] ?? [];
                          return (
                            <td key={date} className="p-1 align-top">
                              {cellTasks.length === 0 ? (
                                <div className="h-8 rounded bg-base-200/50" />
                              ) : (
                                <div className="space-y-1">
                                  {cellTasks.map((task) => (
                                    <TaskCell key={task.id} task={task} toggleAction={toggleAction} />
                                  ))}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}

                  {/* Daily totals */}
                  <tr className="border-t-2">
                    <td className="sticky left-0 z-10 bg-base-100 font-medium text-base-content/50 text-xs">
                      Daily Total
                    </td>
                    {dates.map((date) => {
                      const dayTasks = datedTasks.filter((t) => t.dueDate === date);
                      const dayCompleted = dayTasks.filter((t) => t.status === "completed").length;
                      return (
                        <td key={date} className="text-center text-xs">
                          <span
                            className={dayCompleted === dayTasks.length && dayTasks.length > 0 ? "text-success" : ""}
                          >
                            {dayCompleted}/{dayTasks.length}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          {/* Undated tasks */}
          {undatedTasks.length > 0 && (
            <div className="space-y-3">
              <h3 className="font-medium text-base-content/60 text-sm">Unscheduled ({undatedTasks.length})</h3>
              <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
                {undatedTasks.map((task) => (
                  <TaskCell key={task.id} task={task} toggleAction={toggleAction} expanded />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function TaskCell({
  task,
  toggleAction,
  expanded = false,
}: {
  task: ScheduleTask;
  toggleAction: (formData: FormData) => Promise<void>;
  expanded?: boolean;
}) {
  const isComplete = task.status === "completed";

  return (
    <div className={`rounded border p-1.5 text-xs ${STATUS_BG[task.status] ?? "bg-base-200"}`}>
      <div className="flex items-start gap-1">
        <form action={toggleAction} className="flex-shrink-0 pt-0.5">
          <input type="hidden" name="taskId" value={task.id} />
          <input type="hidden" name="completed" value={isComplete ? "false" : "true"} />
          <button type="submit" className="cursor-pointer" title={isComplete ? "Mark incomplete" : "Mark complete"}>
            {STATUS_ICON[task.status] ?? <CircleDot className="h-3.5 w-3.5 text-base-content/40" />}
          </button>
        </form>
        <div className="min-w-0 flex-1">
          <div className={`font-medium leading-tight ${isComplete ? "line-through opacity-60" : ""}`}>{task.title}</div>
          {expanded && task.description && (
            <div className="mt-0.5 line-clamp-2 text-base-content/60">{task.description}</div>
          )}
          <div className="mt-0.5 flex items-center gap-1">
            {task.assigneeName ? (
              <span className="text-base-content/60">{task.assigneeName}</span>
            ) : (
              !isComplete && <span className="text-warning/80">Unassigned</span>
            )}
            {task.estimatedHours && <span className="text-base-content/40">({task.estimatedHours}h)</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
