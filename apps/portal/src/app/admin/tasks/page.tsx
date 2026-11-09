import { dbAdmin } from "@playa-os/db/client";
import { profiles, tasks } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { areDependenciesMet } from "@playa-os/portal-data/contracts/tasks";
import {
  getTaskPhases,
  getTaskPriorities,
  getTaskStatuses,
  getTaskTeams,
  toBadgeColorMap,
  toLabelMap,
} from "@playa-os/portal-data/tasks/categories";
import { Button, Card } from "@playaos/ui-kit";
import { and, asc, count, desc, eq, isNull, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { listActiveEventParticipantIds } from "@/lib/active-event-participants";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { eventScopeToken, getRequestEventScope, type RenderableEventScope } from "@/lib/request-event-scope";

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

/** The selected event's tasks, or the annual year's tasks that belong to no event (ADR-132). */
function taskScopeCondition(scope: RenderableEventScope): SQL {
  return scope.kind === "event"
    ? eq(tasks.eventId, scope.event.id)
    : (and(eq(tasks.year, scope.year), isNull(tasks.eventId)) as SQL);
}

export default async function AdminTasksPage(props: {
  searchParams: Promise<{ phase?: string; status?: string; team?: string; view?: string }>;
}) {
  const searchParams = await props.searchParams;
  const { orgId, userId, profileId, role } = await requireAdminContext();

  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // requireAdminContext() above admitted the caller, delegates included: that is the gate result.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  // The guard checks the scope the page reads, so the year's single event's override applies too.
  await requireEventFeatureInScope("TasksManagement", orgId, scope.kind === "event" ? scope.event.id : null);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Tasks</h1>
        <AdminScopeUnavailable scope={scope} action="/admin/tasks" feature="tasks" />
      </div>
    );
  }
  const scopeLabel = scope.kind === "event" ? scope.event.name : String(scope.year);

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
  const openSlug = statusRows.find((s) => !s.is_terminal)?.slug ?? "open";

  const whereConditions = [taskScopeCondition(scope), eq(tasks.orgId, orgId)];
  if (searchParams.phase && searchParams.phase !== "all") {
    whereConditions.push(eq(tasks.phase, searchParams.phase as "pre_event" | "build_week" | "burn_week" | "strike"));
  }
  if (searchParams.status && searchParams.status !== "all") {
    whereConditions.push(eq(tasks.status, searchParams.status as "open" | "completed" | "cancelled"));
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
      startDate: tasks.startDate,
      assigneeId: tasks.assigneeId,
      notes: tasks.notes,
      year: tasks.year,
      dependencies: tasks.dependencies,
      assigneeName: assigneeProfiles.name,
    })
    .from(tasks)
    .leftJoin(assigneeProfiles, eq(tasks.assigneeId, assigneeProfiles.id))
    .where(and(...whereConditions))
    .orderBy(asc(tasks.phase), desc(tasks.priority), asc(tasks.dueDate));

  const myTasks = taskRows.filter((t) => t.assigneeId === userId);

  // Blocked badge is derived from unmet dependencies against the full scope's status set
  // (not just the filtered `taskRows`), so dependencies outside the current filter still resolve.
  const allYearStatuses = await dbAdmin
    .select({ id: tasks.id, status: tasks.status })
    .from(tasks)
    .where(and(taskScopeCondition(scope), eq(tasks.orgId, orgId)));
  const statusById = new Map(allYearStatuses.map((t) => [t.id, t.status]));

  function isTaskBlocked(status: string, dependencies: string[] | null): boolean {
    if (status !== openSlug || !dependencies?.length) return false;
    const deps = dependencies.map((id) => ({ id, status: statusById.get(id) ?? null }));
    return !areDependenciesMet(deps, completedSlug);
  }

  type TaskWithAssignee = (typeof taskRows)[number] & {
    assignee: { id: string; name: string | null } | null;
    isBlocked: boolean;
  };
  const taskRowsWithAssignee: TaskWithAssignee[] = taskRows.map((t) => ({
    ...t,
    assignee: t.assigneeId ? { id: t.assigneeId, name: t.assigneeName ?? null } : null,
    isBlocked: isTaskBlocked(t.status, t.dependencies),
  }));

  const adminsRaw = await dbAdmin
    .select({ id: profiles.id, name: profiles.name })
    .from(profiles)
    .where(and(eq(profiles.role, "admin"), eq(profiles.orgId, orgId)))
    .orderBy(asc(profiles.name));
  // An event task can only be assigned to someone taking part in that event.
  const eventParticipants =
    scope.kind === "event"
      ? await listActiveEventParticipantIds(
          orgId,
          scope.event.id,
          adminsRaw.map((a) => a.id),
        )
      : null;
  const admins = adminsRaw
    .filter((a) => !eventParticipants || eventParticipants.has(a.id))
    .map((a) => ({ ...a, name: a.name ?? "Unknown" }));

  const totalTasksResult = await dbAdmin
    .select({ count: count() })
    .from(tasks)
    .where(and(taskScopeCondition(scope), eq(tasks.orgId, orgId)));
  const totalTasks = totalTasksResult[0]?.count ?? 0;

  const completedTasks = taskRows.filter((t) => t.status === completedSlug).length;
  const openTasks = taskRows.filter((t) => t.status === openSlug).length;

  const isScheduleView = searchParams.view === "schedule";

  const todayStr = new Date().toISOString().slice(0, 10);
  const futureTasks = taskRowsWithAssignee.filter((t) => t.startDate && t.startDate > todayStr);
  const activeTaskRows = taskRowsWithAssignee.filter((t) => !(t.startDate && t.startDate > todayStr));

  const scheduleTasks: ScheduleTask[] = activeTaskRows.map((t) => ({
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
    isBlocked: t.isBlocked,
  }));

  return (
    <div key={eventScopeToken(scope)} className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="font-bold text-3xl">Admin Tasks</h1>
          <p className="text-base-content/60">Manage camp tasks for {scopeLabel}</p>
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

      <div className="grid grid-cols-3 gap-4">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{totalTasks}</div>
            <div className="text-base-content/60 text-sm">Total Tasks</div>
          </div>
        </div>
        <div className="card border border-info/30 bg-info/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-info">{openTasks}</div>
            <div className="text-base-content/60 text-sm">Open</div>
          </div>
        </div>
        <div className="card border border-success/30 bg-success/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-success">{completedTasks}</div>
            <div className="text-base-content/60 text-sm">Completed</div>
          </div>
        </div>
      </div>

      {userId && myTasks.length > 0 && (
        <MyTasks
          tasks={activeTaskRows.filter((t) => t.assigneeId === userId)}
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
            tasks={activeTaskRows}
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

      {!isScheduleView && futureTasks.length > 0 && (
        <Card
          noPadding
          title="Future"
          subtitle={`${futureTasks.length} task${futureTasks.length !== 1 ? "s" : ""} with a future start date`}
        >
          <TaskTable
            tasks={futureTasks}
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
        createAction={createTask.bind(null, eventScopeToken(scope))}
      />
    </div>
  );
}
