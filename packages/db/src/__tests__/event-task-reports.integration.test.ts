// @vitest-environment node

import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import {
  getEventBuildWeekTasksByDay,
  getEventMobRequiredTasks,
  getEventOverdueTasks,
  getEventTasksByPhase,
  getEventTasksByTeam,
  getEventTaskTree,
} from "../queries/event-reports";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_TASK_REPORT_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_TASK_REPORT_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;
const ids = {
  org: randomUUID(),
  otherOrg: randomUUID(),
  mainEvent: randomUUID(),
  regionalEvent: randomUUID(),
  otherEvent: randomUUID(),
  mainRootTask: randomUUID(),
  mainOpenChildTask: randomUUID(),
  mainCompletedChildTask: randomUUID(),
  mainOverdueTask: randomUUID(),
  regionalTask: randomUUID(),
  otherOrgTask: randomUUID(),
};

describe.skipIf(!client)("event task report projections", () => {
  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.tasks WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.events WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.organizations WHERE id IN (${ids.org}, ${ids.otherOrg})`;
    });
    await client.end();
  });

  it("keeps task boards, hierarchies and counters isolated by explicit event", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated migration test database");
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES
        (${ids.org}, 'Synthetic Task Reports', ${`event-task-reports-${ids.org}`}),
        (${ids.otherOrg}, 'Synthetic Other Task Reports', ${`event-task-reports-${ids.otherOrg}`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.mainEvent}, ${ids.org}, 'main-event', 'Main Event', 'published', '2037-09-01', '2037-09-03', 'UTC'),
        (${ids.regionalEvent}, ${ids.org}, 'regional-event', 'Regional Event', 'published', '2038-06-01', '2038-06-03', 'UTC'),
        (${ids.otherEvent}, ${ids.otherOrg}, 'other-event', 'Other Event', 'published', '2038-06-01', '2038-06-03', 'UTC')`;
      await tx`INSERT INTO public.tasks
        (id, org_id, event_id, parent_task_id, title, phase, priority, status, team,
          due_date, min_people_required, estimated_duration_hours, year)
        VALUES
        (${ids.mainRootTask}, ${ids.org}, ${ids.mainEvent}, NULL, 'Main root', 'pre_event', 'high', 'open', 'infrastructure', '2037-09-01', 5, 2, EXTRACT(YEAR FROM CURRENT_DATE)::integer),
        (${ids.mainOpenChildTask}, ${ids.org}, ${ids.mainEvent}, ${ids.mainRootTask}, 'Main open child', 'build_week', 'medium', 'open', 'general', '2037-09-02', 1, 1, NULL),
        (${ids.mainCompletedChildTask}, ${ids.org}, ${ids.mainEvent}, ${ids.mainRootTask}, 'Main completed child', 'build_week', 'low', 'completed', 'general', '2037-09-02', 1, 0.5, NULL),
        (${ids.mainOverdueTask}, ${ids.org}, ${ids.mainEvent}, NULL, 'Main overdue', 'strike', 'medium', 'open', 'infrastructure', '2000-01-01', 1, 0.5, NULL),
        (${ids.regionalTask}, ${ids.org}, ${ids.regionalEvent}, NULL, 'Regional task', 'build_week', 'high', 'open', 'kitchen', '2038-06-01', 4, 1.5, NULL),
        (${ids.otherOrgTask}, ${ids.otherOrg}, ${ids.otherEvent}, NULL, 'Other org task', 'build_week', 'high', 'open', 'kitchen', '2038-06-01', 4, 1.5, NULL)`;
    });

    const mainBuildTasks = await getEventBuildWeekTasksByDay(ids.org, ids.mainEvent);
    expect(mainBuildTasks).toHaveLength(3);
    expect(mainBuildTasks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: ids.mainRootTask, eventId: ids.mainEvent, buildDayNumber: 1 }),
        expect.objectContaining({ id: ids.mainOpenChildTask, eventId: ids.mainEvent, buildDayNumber: 2 }),
        expect.objectContaining({ id: ids.mainCompletedChildTask, eventId: ids.mainEvent, buildDayNumber: 2 }),
      ]),
    );
    await expect(getEventBuildWeekTasksByDay(ids.org, ids.regionalEvent)).resolves.toEqual([
      expect.objectContaining({ id: ids.regionalTask, eventId: ids.regionalEvent, buildDayNumber: 1 }),
    ]);
    await expect(getEventBuildWeekTasksByDay(ids.org, ids.otherEvent)).resolves.toEqual([]);

    await expect(getEventMobRequiredTasks(ids.org, ids.mainEvent)).resolves.toEqual([
      expect.objectContaining({ id: ids.mainRootTask, eventId: ids.mainEvent, minPeopleRequired: 5 }),
    ]);
    await expect(getEventMobRequiredTasks(ids.org, ids.regionalEvent)).resolves.toEqual([
      expect.objectContaining({ id: ids.regionalTask, eventId: ids.regionalEvent, minPeopleRequired: 4 }),
    ]);
    await expect(getEventOverdueTasks(ids.org, ids.mainEvent)).resolves.toEqual([
      expect.objectContaining({ id: ids.mainOverdueTask, eventId: ids.mainEvent }),
    ]);

    const mainTree = await getEventTaskTree(ids.org, ids.mainEvent);
    expect(mainTree).toHaveLength(4);
    expect(mainTree).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: ids.mainRootTask, eventId: ids.mainEvent, depth: 0, childCount: 2 }),
        expect.objectContaining({
          id: ids.mainCompletedChildTask,
          eventId: ids.mainEvent,
          parentTaskId: ids.mainRootTask,
          depth: 1,
        }),
      ]),
    );
    await expect(getEventTaskTree(ids.org, ids.regionalEvent)).resolves.toEqual([
      expect.objectContaining({ id: ids.regionalTask, eventId: ids.regionalEvent, depth: 0 }),
    ]);

    await expect(getEventTasksByPhase(ids.org, ids.mainEvent)).resolves.toEqual([
      expect.objectContaining({ eventId: ids.mainEvent, phase: "pre_event", status: "open", taskCount: 1 }),
      expect.objectContaining({ eventId: ids.mainEvent, phase: "build_week", status: "open", taskCount: 1 }),
      expect.objectContaining({ eventId: ids.mainEvent, phase: "build_week", status: "completed", taskCount: 1 }),
      expect.objectContaining({ eventId: ids.mainEvent, phase: "strike", status: "open", taskCount: 1 }),
    ]);
    await expect(getEventTasksByTeam(ids.org, ids.mainEvent)).resolves.toEqual([
      expect.objectContaining({ eventId: ids.mainEvent, team: "infrastructure", totalTasks: 2 }),
      expect.objectContaining({ eventId: ids.mainEvent, team: "general", totalTasks: 2 }),
    ]);
    await expect(getEventTasksByTeam(ids.org, ids.regionalEvent)).resolves.toEqual([
      expect.objectContaining({ eventId: ids.regionalEvent, team: "kitchen", totalTasks: 1 }),
    ]);

    const legacyRows = await client`
      SELECT
        (SELECT count(*)::int FROM public.build_week_tasks_by_day WHERE id IN (${ids.mainRootTask}, ${ids.mainOpenChildTask})) AS build_week,
        (SELECT count(*)::int FROM public.mob_required_tasks WHERE id = ${ids.mainRootTask}) AS mob_required,
        (SELECT count(*)::int FROM public.overdue_tasks WHERE id = ${ids.mainOverdueTask}) AS overdue,
        (SELECT count(*)::int FROM public.task_tree WHERE id IN (${ids.mainRootTask}, ${ids.mainOpenChildTask})) AS task_tree,
        (SELECT count(*)::int FROM public.tasks_by_phase WHERE org_id = ${ids.org}) AS tasks_by_phase,
        (SELECT count(*)::int FROM public.tasks_by_team WHERE org_id = ${ids.org}) AS tasks_by_team`;
    expect(legacyRows).toEqual([
      { build_week: 0, mob_required: 0, overdue: 0, task_tree: 0, tasks_by_phase: 0, tasks_by_team: 0 },
    ]);

    const grants = await client`
      SELECT
        has_table_privilege('anon', 'public.event_task_tree', 'SELECT') AS anon_can_read,
        has_table_privilege('authenticated', 'public.event_task_tree', 'SELECT') AS authenticated_can_read,
        has_table_privilege('rls_client', 'public.event_task_tree', 'SELECT') AS rls_client_can_read,
        has_table_privilege('service_role', 'public.event_task_tree', 'SELECT') AS service_role_can_read,
        has_function_privilege('anon', 'public.get_event_task_tree(uuid,uuid)', 'EXECUTE') AS anon_can_traverse,
        has_function_privilege('authenticated', 'public.get_event_task_tree(uuid,uuid)', 'EXECUTE') AS authenticated_can_traverse,
        has_function_privilege('rls_client', 'public.get_event_task_tree(uuid,uuid)', 'EXECUTE') AS rls_client_can_traverse,
        has_function_privilege('service_role', 'public.get_event_task_tree(uuid,uuid)', 'EXECUTE') AS service_role_can_traverse`;
    expect(grants).toEqual([
      {
        anon_can_read: false,
        authenticated_can_read: false,
        rls_client_can_read: false,
        service_role_can_read: true,
        anon_can_traverse: false,
        authenticated_can_traverse: false,
        rls_client_can_traverse: false,
        service_role_can_traverse: true,
      },
    ]);
  });
});
