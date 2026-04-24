import { and, asc, count, desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { SectionCard } from "@/components/ui/section-card";
import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { profiles, tasks } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";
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
  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  try {
    await db.insert(tasks).values({
      title: formData.get("title") as string,
      description: (formData.get("description") as string) || null,
      phase: formData.get("phase") as "pre_event" | "build_week" | "burn_week" | "strike",
      priority: formData.get("priority") as "low" | "medium" | "high" | "urgent",
      team: formData.get("team") as
        | "infrastructure"
        | "kitchen"
        | "power"
        | "water"
        | "entertainment"
        | "logistics"
        | "placement"
        | "general"
        | "lounge",
      estimatedDurationHours: formData.get("estimatedHours")
        ? String(parseFloat(formData.get("estimatedHours") as string))
        : null,
      dueDate: (formData.get("dueDate") as string) || null,
      assigneeId: (formData.get("assigneeId") as string) || null,
      year,
      orgId,
    });
  } catch (err) {
    logError(err, { action: "createTask" });
  }
  invalidate.adminTasks();
}

async function updateTaskStatus(formData: FormData) {
  "use server";
  const taskId = formData.get("taskId") as string;
  const nextStatus = formData.get("status") as string;

  const statusRows = await getTaskStatuses();
  const contractOptions = {
    allowedStatusSlugs: statusRows.map((s) => s.slug),
    completedSlug: statusRows.find((s) => s.is_completed)?.slug ?? "completed",
    cancelledSlug: statusRows.find((s) => s.is_terminal && !s.is_completed)?.slug ?? "cancelled",
  };

  try {
    const context = await loadTaskStatusGuardContext(taskId);
    assertTaskStatusTransitionContract(context, nextStatus, contractOptions);
    await db
      .update(tasks)
      .set({ status: nextStatus as "not_started" | "in_progress" | "completed" | "blocked" | "cancelled" })
      .where(eq(tasks.id, taskId));
    invalidate.adminTasks();
  } catch (err) {
    logError(err, { action: "updateTaskStatus", extra: { taskId, nextStatus } });
    throw err;
  }
}

async function updateTaskAssignee(formData: FormData) {
  "use server";
  const taskId = formData.get("taskId") as string;
  const assigneeId = formData.get("assigneeId") as string;

  try {
    await db
      .update(tasks)
      .set({ assigneeId: assigneeId || null })
      .where(eq(tasks.id, taskId));
  } catch (err) {
    logError(err, { action: "updateTaskAssignee" });
  }
  invalidate.adminTasks();
}

async function deleteTask(formData: FormData) {
  "use server";
  const taskId = formData.get("taskId") as string;

  try {
    await db.delete(tasks).where(eq(tasks.id, taskId));
  } catch (err) {
    logError(err, { action: "deleteTask" });
  }
  invalidate.adminTasks();
}

async function updateTask(formData: FormData) {
  "use server";
  const taskId = formData.get("taskId") as string;
  const nextStatus = formData.get("status") as string;

  const statusRows = await getTaskStatuses();
  const contractOptions = {
    allowedStatusSlugs: statusRows.map((s) => s.slug),
    completedSlug: statusRows.find((s) => s.is_completed)?.slug ?? "completed",
    cancelledSlug: statusRows.find((s) => s.is_terminal && !s.is_completed)?.slug ?? "cancelled",
  };

  try {
    const context = await loadTaskStatusGuardContext(taskId);
    assertTaskStatusTransitionContract(context, nextStatus, contractOptions);

    await db
      .update(tasks)
      .set({
        title: formData.get("title") as string,
        description: (formData.get("description") as string) || null,
        notes: (formData.get("notes") as string) || null,
        phase: formData.get("phase") as "pre_event" | "build_week" | "burn_week" | "strike",
        priority: formData.get("priority") as "low" | "medium" | "high" | "urgent",
        status: nextStatus as "not_started" | "in_progress" | "completed" | "blocked" | "cancelled",
        team: formData.get("team") as
          | "infrastructure"
          | "kitchen"
          | "power"
          | "water"
          | "entertainment"
          | "logistics"
          | "placement"
          | "general"
          | "lounge",
        estimatedDurationHours: formData.get("estimatedHours")
          ? String(parseFloat(formData.get("estimatedHours") as string))
          : null,
        dueDate: (formData.get("dueDate") as string) || null,
        assigneeId: (formData.get("assigneeId") as string) || null,
      })
      .where(eq(tasks.id, taskId));

    invalidate.adminTasks();
  } catch (err) {
    logError(err, { action: "updateTask", extra: { taskId, nextStatus } });
    throw err;
  }
}

async function toggleTaskComplete(formData: FormData) {
  "use server";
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
    const context = await loadTaskStatusGuardContext(taskId);

    if (completed) {
      if (context.task.status === completedSlug) return;
      assertTaskStatusTransitionContract(context, completedSlug, contractOptions);
      await db
        .update(tasks)
        .set({ status: completedSlug as "not_started" | "in_progress" | "completed" | "blocked" | "cancelled" })
        .where(eq(tasks.id, taskId));
    } else {
      if (context.task.status !== completedSlug) return;
      assertTaskStatusTransitionContract(context, "in_progress", contractOptions);
      await db.update(tasks).set({ status: "in_progress" }).where(eq(tasks.id, taskId));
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
  const { orgId, userId } = await requireOrgContext();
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

  // Build where conditions
  const whereConditions = [eq(tasks.year, currentYear), eq(tasks.orgId, orgId)];
  if (searchParams.phase && searchParams.phase !== "all") {
    whereConditions.push(eq(tasks.phase, searchParams.phase as "pre_event" | "build_week" | "burn_week" | "strike"));
  }
  if (searchParams.status && searchParams.status !== "all") {
    whereConditions.push(
      eq(tasks.status, searchParams.status as "not_started" | "in_progress" | "completed" | "blocked" | "cancelled"),
    );
  }
  if (searchParams.team && searchParams.team !== "all" && TEAMS.includes(searchParams.team)) {
    whereConditions.push(
      eq(
        tasks.team,
        searchParams.team as
          | "infrastructure"
          | "kitchen"
          | "power"
          | "water"
          | "entertainment"
          | "logistics"
          | "placement"
          | "general"
          | "lounge",
      ),
    );
  }

  const assigneeProfiles = alias(profiles, "assignee_profiles");

  const taskRows = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      description: tasks.description,
      phase: tasks.phase,
      priority: tasks.priority,
      status: tasks.status,
      team: tasks.team,
      estimatedDurationHours: tasks.estimatedDurationHours,
      dueDate: tasks.dueDate,
      assigneeId: tasks.assigneeId,
      notes: tasks.notes,
      year: tasks.year,
      assigneeName: assigneeProfiles.name,
    })
    .from(tasks)
    .leftJoin(assigneeProfiles, eq(tasks.assigneeId, assigneeProfiles.id))
    .where(and(...whereConditions))
    .orderBy(asc(tasks.phase), desc(tasks.priority), asc(tasks.dueDate));

  // Filter tasks assigned to current user
  const myTasks = taskRows.filter((t) => t.assigneeId === userId);

  // Add assignee object to match expected shape for components
  type TaskWithAssignee = (typeof taskRows)[number] & { assignee: { id: string; name: string | null } | null };
  const taskRowsWithAssignee: TaskWithAssignee[] = taskRows.map((t) => ({
    ...t,
    assignee: t.assigneeId ? { id: t.assigneeId, name: t.assigneeName ?? null } : null,
  }));

  // Get admin members for assignment
  const adminsRaw = await db
    .select({ id: profiles.id, name: profiles.name })
    .from(profiles)
    .where(and(eq(profiles.role, "admin"), eq(profiles.orgId, orgId)))
    .orderBy(asc(profiles.name));
  const admins = adminsRaw.map((a) => ({ ...a, name: a.name ?? "Unknown" }));

  // Stats (total is unfiltered)
  const totalTasksResult = await db
    .select({ count: count() })
    .from(tasks)
    .where(and(eq(tasks.year, currentYear), eq(tasks.orgId, orgId)));
  const totalTasks = totalTasksResult[0]?.count ?? 0;

  const completedTasks = taskRows.filter((t) => t.status === completedSlug).length;
  const inProgressTasks = taskRows.filter((t) => t.status === inProgressSlug).length;
  const blockedTasks = taskRows.filter((t) => t.status === blockedSlug).length;

  const isScheduleView = searchParams.view === "schedule";

  const scheduleTasks: ScheduleTask[] = taskRowsWithAssignee.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    phase: t.phase,
    status: t.status,
    team: t.team,
    priority: t.priority,
    dueDate: t.dueDate,
    assigneeName: t.assignee?.name ?? null,
    estimatedHours: t.estimatedDurationHours ? Number(t.estimatedDurationHours) : null,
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
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{totalTasks}</div>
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
      {userId && myTasks.length > 0 && (
        <MyTasks
          tasks={taskRowsWithAssignee.filter((t) => t.assigneeId === userId)}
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
        <SectionCard noPadding>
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
                  className="select select-bordered select-sm w-32 bg-base-200"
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
                  className="select select-bordered select-sm w-32 bg-base-200"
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
                  className="select select-bordered select-sm w-32 bg-base-200"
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
            tasks={taskRowsWithAssignee}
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
        </SectionCard>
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
