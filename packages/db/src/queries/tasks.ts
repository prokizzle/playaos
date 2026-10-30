import { and, eq, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { tasks } from "../schema/tasks";

type TaskFilters = {
  /** Filter by build phase. */
  phase?: (typeof tasks.$inferSelect)["phase"];
  /** Filter by status. */
  status?: (typeof tasks.$inferSelect)["status"];
  /** Filter by team. */
  team?: (typeof tasks.$inferSelect)["team"];
  /** Filter to a specific year. */
  year?: number;
  /** Filter to a canonical event. */
  eventId?: string;
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

/** List camp tasks with optional filters, scoped to org. */
export async function listTasks(orgId: string, filters: TaskFilters = {}) {
  const conditions: SQL[] = [eq(tasks.orgId, orgId)];

  if (filters.phase !== undefined) conditions.push(eq(tasks.phase, filters.phase));
  if (filters.status !== undefined) conditions.push(eq(tasks.status, filters.status));
  if (filters.team !== undefined) conditions.push(eq(tasks.team, filters.team));
  if (filters.year !== undefined) conditions.push(eq(tasks.year, filters.year));
  if (filters.eventId !== undefined) conditions.push(eq(tasks.eventId, filters.eventId));

  return dbAdmin.query.tasks.findMany({
    where: and(...conditions),
    // Secondary sort on id keeps offset pagination deterministic when sortOrder ties.
    orderBy: [tasks.sortOrder, tasks.id],
    limit: filters.limit,
    offset: filters.offset,
  });
}

/** Get a single task by ID, scoped to org. */
export async function getTaskById(id: string, orgId: string) {
  return dbAdmin.query.tasks.findFirst({
    where: and(eq(tasks.id, id), eq(tasks.orgId, orgId)),
  });
}
