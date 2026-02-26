import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import {
  getTaskPhases,
  getTaskPriorities,
  getTaskStatuses,
  getTaskTeams,
  toBadgeColorMap,
  toLabelMap,
} from "@/lib/tasks/categories";
import { assertTaskStatusTransitionContract, loadTaskStatusGuardContext } from "@/lib/tasks/task-status-contract";

import { MyTasks } from "./my-tasks";
import { TaskForm } from "./task-form";
import type { ScheduleTask } from "./task-schedule-grid";
import { TaskScheduleGrid } from "./task-schedule-grid";
import { TaskTable } from "./task-table";

async function createTask(formData: FormData) {
  "use server";
  const supabase = await createServiceClient();
  const year = new Date().getFullYear();

  const { error } = await (supabase as any).from("tasks").insert({
    title: formData.get("title") as string,
    description: (formData.get("description") as string) || null,
    phase: formData.get("phase") as string,
    priority: formData.get("priority") as string,
    team: formData.get("team") as string,
    estimated_duration_hours: formData.get("estimatedHours")
      ? parseFloat(formData.get("estimatedHours") as string)
      : null,
    due_date: (formData.get("dueDate") as string) || null,
    assignee_id: (formData.get("assigneeId") as string) || null,
    year,
  });

  if (error) logError(error, { action: "createTask" });
  invalidate.adminTasks();
}

async function updateTaskStatus(formData: FormData) {
  "use server";
  const supabase = await createServiceClient();
  const taskId = formData.get("taskId") as string;
  const nextStatus = formData.get("status") as string;

  const statusRows = await getTaskStatuses();
  const contractOptions = {
    allowedStatusSlugs: statusRows.map((s) => s.slug),
    completedSlug: statusRows.find((s) => s.is_completed)?.slug ?? "completed",
    cancelledSlug: statusRows.find((s) => s.is_terminal && !s.is_completed)?.slug ?? "cancelled",
  };

  try {
    const context = await loadTaskStatusGuardContext(supabase, taskId);
    assertTaskStatusTransitionContract(context, nextStatus, contractOptions);
    const { error } = await (supabase as any).from("tasks").update({ status: nextStatus }).eq("id", taskId);
    if (error) {
      logError(error, { action: "updateTaskStatus" });
      return;
    }
    invalidate.adminTasks();
  } catch (err) {
    logError(err, { action: "updateTaskStatus", extra: { taskId, nextStatus } });
    throw err;
  }
}

async function updateTaskAssignee(formData: FormData) {
  "use server";
  const supabase = await createServiceClient();
  const taskId = formData.get("taskId") as string;
  const assigneeId = formData.get("assigneeId") as string;

  const { error } = await (supabase as any)
    .from("tasks")
    .update({ assignee_id: assigneeId || null })
    .eq("id", taskId);

  if (error) logError(error, { action: "updateTaskAssignee" });
  invalidate.adminTasks();
}

async function deleteTask(formData: FormData) {
  "use server";
  const supabase = await createServiceClient();
  const taskId = formData.get("taskId") as string;

  const { error } = await (supabase as any).from("tasks").delete().eq("id", taskId);
  if (error) logError(error, { action: "deleteTask" });
  invalidate.adminTasks();
}

async function updateTask(formData: FormData) {
  "use server";
  const supabase = await createServiceClient();
  const taskId = formData.get("taskId") as string;
  const nextStatus = formData.get("status") as string;

  const statusRows = await getTaskStatuses();
  const contractOptions = {
    allowedStatusSlugs: statusRows.map((s) => s.slug),
    completedSlug: statusRows.find((s) => s.is_completed)?.slug ?? "completed",
    cancelledSlug: statusRows.find((s) => s.is_terminal && !s.is_completed)?.slug ?? "cancelled",
  };

  try {
    const context = await loadTaskStatusGuardContext(supabase, taskId);
    assertTaskStatusTransitionContract(context, nextStatus, contractOptions);

    const { error } = await (supabase as any)
      .from("tasks")
      .update({
        title: formData.get("title") as string,
        description: (formData.get("description") as string) || null,
        notes: (formData.get("notes") as string) || null,
        phase: formData.get("phase") as string,
        priority: formData.get("priority") as string,
        status: nextStatus,
        team: formData.get("team") as string,
        estimated_duration_hours: formData.get("estimatedHours")
          ? parseFloat(formData.get("estimatedHours") as string)
          : null,
        due_date: (formData.get("dueDate") as string) || null,
        assignee_id: (formData.get("assigneeId") as string) || null,
      })
      .eq("id", taskId);

    if (error) {
      logError(error, { action: "updateTask" });
      return;
    }
    invalidate.adminTasks();
  } catch (err) {
    logError(err, { action: "updateTask", extra: { taskId, nextStatus } });
    throw err;
  }
}

async function toggleTaskComplete(formData: FormData) {
  "use server";
  const supabase = await createServiceClient();
  const taskId = formData.get("taskId") as string;
  const completed = formData.get("completed") === "true";

  const statusRows = await getTaskStatuses();
  const completedSlug = statusRows.find((s) => s.is_completed)?.slug ?? "completed";
  const contractOptions = {
    allowedStatusSlugs: statusRows.map((s) => s.slug),
    completedSlug,
    cancelledSlug: statusRows.find((s) => s.is_terminal && !s.is_completed)?.slug ?? "cancelled",
  };

  try {
    const context = await loadTaskStatusGuardContext(supabase, taskId);

    if (completed) {
      if (context.task.status === completedSlug) return;

      assertTaskStatusTransitionContract(context, completedSlug, contractOptions);

      const { error } = await (supabase as any).from("tasks").update({ status: completedSlug }).eq("id", taskId);
      if (error) {
        logError(error, { action: "toggleTaskComplete" });
        return;
      }
    } else {
      if (context.task.status !== completedSlug) return;

      assertTaskStatusTransitionContract(context, "in_progress", contractOptions);

      const { error } = await (supabase as any).from("tasks").update({ status: "in_progress" }).eq("id", taskId);
      if (error) {
        logError(error, { action: "toggleTaskComplete" });
        return;
      }
    }
    invalidate.adminTasks();
  } catch (err) {
    logError(err, { action: "toggleTaskComplete", extra: { taskId, completed } });
    throw err;
  }
}

export default async function AdminTasksPage(props: {
  searchParams: Promise<{ phase?: string; status?: string; team?: string; view?: string }>;
}) {
  const searchParams = await props.searchParams;
  const supabase = await createServiceClient();
  const authClient = await createClient();
  const currentYear = new Date().getFullYear();

  const [phases, priorities, statusRows, teams] = await Promise.all([
    getTaskPhases(),
    getTaskPriorities(),
    getTaskStatuses(),
    getTaskTeams(),
  ]);

  const PHASES = phases.map((p) => p.slug);
  const PRIORITIES = priorities.map((p) => p.slug);
  const STATUSES = statusRows.map((s) => s.slug);
  const TEAMS = teams.map((t) => t.slug);

  const phaseLabels = toLabelMap(phases);
  const priorityColors = toBadgeColorMap(priorities);
  const statusLabels = toLabelMap(statusRows);
  const statusColors = toBadgeColorMap(statusRows);
  const teamLabels = toLabelMap(teams);

  const completedSlug = statusRows.find((s) => s.is_completed)?.slug ?? "completed";
  const inProgressSlug = "in_progress";
  const blockedSlug = "blocked";

  // Get current user
  const {
    data: { user },
  } = await authClient.auth.getUser();
  const { data: currentProfile } = user
    ? await supabase.from("profiles").select("id").eq("id", user.id).single()
    : { data: null };

  // Get all tasks with filters
  let query = supabase
    .from("tasks")
    .select(`
      *,
      assignee:profiles!assignee_id(id, name)
    `)
    .eq("year", currentYear)
    .order("phase")
    .order("priority", { ascending: false })
    .order("due_date", { nullsFirst: false });

  if (searchParams.phase && searchParams.phase !== "all") {
    query = query.eq("phase", searchParams.phase as "strike" | "pre_event" | "build_week" | "burn_week");
  }

  if (searchParams.status && searchParams.status !== "all") {
    query = query.eq("status", searchParams.status as "cancelled" | "not_started" | "in_progress" | "completed" | "blocked");
  }

  const teamFilter = searchParams.team;
  if (teamFilter && teamFilter !== "all" && TEAMS.includes(teamFilter)) {
    query = query.eq("team", teamFilter as "power" | "water" | "entertainment" | "infrastructure" | "kitchen" | "general" | "logistics" | "placement" | "lounge");
  }

  const { data: tasks } = await query;

  // Filter tasks assigned to current user
  const myTasks = currentProfile ? (tasks?.filter((t) => t.assignee_id === currentProfile.id) ?? []) : [];

  // Get team summary
  const { data: _teamSummary } = await supabase.from("tasks_by_team").select("*");

  // Get admin members for assignment
  const { data: adminsRaw } = await supabase.from("profiles").select("id, name").eq("role", "admin").order("name");
  const admins = (adminsRaw ?? []).map((a) => ({ ...a, name: a.name ?? "Unknown" }));

  // Stats (total is unfiltered so it doesn't change with filters)
  const { count: totalTasks } = await supabase
    .from("tasks")
    .select("*", { count: "exact", head: true })
    .eq("year", currentYear);
  const completedTasks = tasks?.filter((t) => t.status === completedSlug).length ?? 0;
  const inProgressTasks = tasks?.filter((t) => t.status === inProgressSlug).length ?? 0;
  const blockedTasks = tasks?.filter((t) => t.status === blockedSlug).length ?? 0;

  const isScheduleView = searchParams.view === "schedule";

  // Transform tasks for schedule grid
  const scheduleTasks: ScheduleTask[] = (tasks ?? []).map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    phase: t.phase,
    status: t.status,
    team: t.team,
    priority: t.priority,
    dueDate: t.due_date,
    assigneeName: (t.assignee as { id: string; name: string | null } | null)?.name ?? null,
    estimatedHours: t.estimated_duration_hours,
  }));

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="font-bold text-3xl">Admin Tasks</h1>
          <p className="text-base-content/60">Manage camp tasks for {currentYear}</p>
        </div>
        <div className="join">
          <a
            href={`/admin/tasks?${new URLSearchParams({ ...searchParams, view: "list" }).toString()}`}
            className={`join-item btn btn-sm ${!isScheduleView ? "btn-active" : ""}`}
          >
            List
          </a>
          <a
            href={`/admin/tasks?${new URLSearchParams({ ...searchParams, view: "schedule" }).toString()}`}
            className={`join-item btn btn-sm ${isScheduleView ? "btn-active" : ""}`}
          >
            Schedule
          </a>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{totalTasks ?? 0}</div>
            <div className="text-base-content/60 text-sm">Total Tasks</div>
          </div>
        </div>
        <div className="card border border-info/30 bg-info/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-info">{inProgressTasks}</div>
            <div className="text-base-content/60 text-sm">In Progress</div>
          </div>
        </div>
        <div className="card border border-success/30 bg-success/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-success">{completedTasks}</div>
            <div className="text-base-content/60 text-sm">Completed</div>
          </div>
        </div>
        <div className="card border border-error/30 bg-error/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-error">{blockedTasks}</div>
            <div className="text-base-content/60 text-sm">Blocked</div>
          </div>
        </div>
      </div>

      {/* My Tasks */}
      {currentProfile && (
        <MyTasks
          tasks={myTasks}
          phaseLabels={phaseLabels}
          priorityColors={priorityColors}
          teamLabels={teamLabels}
          toggleAction={toggleTaskComplete}
        />
      )}

      {/* Schedule Grid View */}
      {isScheduleView && <TaskScheduleGrid tasks={scheduleTasks} toggleAction={toggleTaskComplete} />}

      {/* List View: Filters + Table */}
      {!isScheduleView && (
        <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
          <div className="border-base-300 border-b bg-base-200/50 p-4">
            <form className="flex flex-wrap gap-4">
              <fieldset className="fieldset">
                <label className="fieldset-legend sr-only" htmlFor="filter-phase">
                  Phase
                </label>
                <select
                  id="filter-phase"
                  name="phase"
                  defaultValue={searchParams.phase || "all"}
                  className="select select-bordered select-sm w-32"
                >
                  <option value="all">All Phases</option>
                  {PHASES.map((p) => (
                    <option key={p} value={p}>
                      {phaseLabels[p]}
                    </option>
                  ))}
                </select>
              </fieldset>
              <fieldset className="fieldset">
                <label className="fieldset-legend sr-only" htmlFor="filter-task-status">
                  Status
                </label>
                <select
                  id="filter-task-status"
                  name="status"
                  defaultValue={searchParams.status || "all"}
                  className="select select-bordered select-sm w-32"
                >
                  <option value="all">All Statuses</option>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {statusLabels[s]}
                    </option>
                  ))}
                </select>
              </fieldset>
              <fieldset className="fieldset">
                <label className="fieldset-legend sr-only" htmlFor="filter-team">
                  Team
                </label>
                <select
                  id="filter-team"
                  name="team"
                  defaultValue={searchParams.team || "all"}
                  className="select select-bordered select-sm w-32"
                >
                  <option value="all">All Teams</option>
                  {TEAMS.map((t) => (
                    <option key={t} value={t}>
                      {teamLabels[t]}
                    </option>
                  ))}
                </select>
              </fieldset>
              <button type="submit" className="btn btn-sm btn-primary">
                Filter
              </button>
              <a href="/admin/tasks" className="btn btn-sm btn-outline">
                Clear
              </a>
            </form>
          </div>

          {/* Tasks Table */}
          <TaskTable
            tasks={(tasks ?? []).map((t) => ({
              ...t,
              assignee: t.assignee as { id: string; name: string | null } | null,
            }))}
            admins={admins}
            phases={PHASES}
            phaseLabels={phaseLabels}
            priorities={PRIORITIES}
            priorityColors={priorityColors}
            statuses={STATUSES}
            statusLabels={statusLabels}
            statusColors={statusColors}
            teams={TEAMS}
            teamLabels={teamLabels}
            toggleAction={toggleTaskComplete}
            updateTaskAction={updateTask}
            updateStatusAction={updateTaskStatus}
            updateAssigneeAction={updateTaskAssignee}
            deleteTaskAction={deleteTask}
          />
        </div>
      )}

      {/* Add Task Form */}
      <TaskForm
        phases={PHASES}
        phaseLabels={phaseLabels}
        priorities={PRIORITIES}
        priorityLabels={toLabelMap(priorities)}
        teams={TEAMS}
        teamLabels={teamLabels}
        admins={admins}
        createAction={createTask}
      />
    </div>
  );
}
