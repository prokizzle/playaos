import { dbAdmin } from "@playa-os/db/client";
import { profiles, tasks } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  getTaskPhases,
  getTaskPriorities,
  getTaskStatuses,
  getTaskTeams,
  toBadgeColorMap,
  toLabelMap,
} from "@playa-os/portal-data/tasks/categories";
import { Button, Card } from "@playaos/ui-kit";
import { and, asc, count, desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import {
  createTask,
  deleteTask,
  toggleTaskComplete,
  updateTask,
  updateTaskAssignee,
  updateTaskStatus,
} from "./actions";
import { MyTasks } from "./my-tasks";
import { TaskForm } from "./task-form";
import type { ScheduleTask } from "./task-schedule-grid";
import { TaskScheduleGrid } from "./task-schedule-grid";
import { TaskTable } from "./task-table";
export default async function AdminTasksPage(props: {
  searchParams: Promise<{ phase?: string; status?: string; team?: string; view?: string }>;
}) {
  const searchParams = await props.searchParams;
  const { orgId, userId } = await requireAdminContext();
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
  const cancelledSlug = statusRows.find((s) => s.is_terminal && !s.is_completed)?.slug ?? "cancelled";
  const inProgressSlug = "in_progress";
  const blockedSlug = "blocked";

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

  const taskRows = await dbAdmin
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

  const myTasks = taskRows.filter((t) => t.assigneeId === userId);

  type TaskWithAssignee = (typeof taskRows)[number] & { assignee: { id: string; name: string | null } | null };
  const taskRowsWithAssignee: TaskWithAssignee[] = taskRows.map((t) => ({
    ...t,
    assignee: t.assigneeId ? { id: t.assigneeId, name: t.assigneeName ?? null } : null,
  }));

  const adminsRaw = await dbAdmin
    .select({ id: profiles.id, name: profiles.name })
    .from(profiles)
    .where(and(eq(profiles.role, "admin"), eq(profiles.orgId, orgId)))
    .orderBy(asc(profiles.name));
  const admins = adminsRaw.map((a) => ({ ...a, name: a.name ?? "Unknown" }));

  const totalTasksResult = await dbAdmin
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
          <Button asChild size="sm" className={`join-item ${!isScheduleView ? "btn-active" : ""}`}>
            <a href={`/admin/tasks?${new URLSearchParams({ ...searchParams, view: "list" }).toString()}`}>List</a>
          </Button>
          <Button asChild size="sm" className={`join-item ${isScheduleView ? "btn-active" : ""}`}>
            <a href={`/admin/tasks?${new URLSearchParams({ ...searchParams, view: "schedule" }).toString()}`}>
              Schedule
            </a>
          </Button>
        </div>
      </div>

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

      {userId && myTasks.length > 0 && (
        <MyTasks
          tasks={taskRowsWithAssignee.filter((t) => t.assigneeId === userId)}
          completedSlug={completedSlug}
          cancelledSlug={cancelledSlug}
          phaseLabels={phaseLabels}
          priorityColors={priorityColors}
          teamLabels={teamLabels}
          toggleAction={toggleTaskComplete}
        />
      )}

      {isScheduleView && (
        <TaskScheduleGrid
          tasks={scheduleTasks}
          completedSlug={completedSlug}
          cancelledSlug={cancelledSlug}
          toggleAction={toggleTaskComplete}
        />
      )}

      {!isScheduleView && (
        <Card noPadding>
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
              <Button variant="primary" size="sm" type="submit">
                Filter
              </Button>
              <Button asChild variant="outline" size="sm">
                <a href="/admin/tasks">Clear</a>
              </Button>
            </form>
          </div>

          <TaskTable
            tasks={taskRowsWithAssignee}
            completedSlug={completedSlug}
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
        </Card>
      )}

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
