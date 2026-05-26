import type { NextRequest } from "next/server";

import { ContractError } from "@playa-os/portal-data/contracts";
import { TASK_STATUSES } from "@playa-os/portal-data/contracts/tasks";
import {
  assertTaskStatusTransitionContract,
  loadTaskStatusGuardContext,
} from "@playa-os/portal-data/tasks/task-status-contract";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/drizzle";
import { tasks } from "@/lib/drizzle/schema/schema";

const taskActionSchema = z.object({
  taskId: z.string().min(1, "taskId is required"),
  action: z.literal("update_status"),
  status: z.enum(TASK_STATUSES, { message: `Must be one of: ${TASK_STATUSES.join(", ")}` }),
});

/**
 * GET /api/admin/tasks
 * Returns tasks assigned to the authenticated admin.
 * Query params:
 *   - status: comma-separated status filter (default: not_started,in_progress,blocked)
 *   - category: filter by category
 *   - all: if "true" and super_admin, return all tasks
 *   - limit: max results (default 50)
 *   - offset: pagination offset (default 0)
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const orgId = user.orgId;
    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get("status");
    const category = searchParams.get("category");
    const showAll = searchParams.get("all") === "true" && user.role === "super_admin";
    const limit = Math.min(parseInt(searchParams.get("limit") || "50", 10), 100);
    const offset = parseInt(searchParams.get("offset") || "0", 10);

    const conditions = [eq(tasks.orgId, orgId)];

    if (!showAll) {
      conditions.push(eq(tasks.assigneeId, user.id));
    }

    if (statusParam) {
      const statuses = statusParam
        .split(",")
        .filter((s) => TASK_STATUSES.includes(s as (typeof TASK_STATUSES)[number]));
      if (statuses.length > 0) {
        conditions.push(inArray(tasks.status, statuses as (typeof TASK_STATUSES)[number][]));
      }
    }

    if (category) {
      conditions.push(eq(tasks.team, category as (typeof tasks.team.enumValues)[number]));
    }

    const whereClause = and(...conditions);

    const [taskResults, countResult] = await Promise.all([
      db.query.tasks.findMany({
        where: whereClause,
        orderBy: [asc(tasks.dueDate)],
        limit,
        offset,
      }),
      db.select({ count: sql<number>`count(*)` }).from(tasks).where(whereClause),
    ]);

    const total = Number(countResult[0]?.count ?? 0);

    const transformedTasks = taskResults.map((task) => ({
      id: task.id,
      title: task.title,
      description: task.description,
      status: task.status,
      team: task.team,
      priority: task.priority,
      phase: task.phase,
      assigneeId: task.assigneeId,
      dueDate: task.dueDate,
      estimatedHours: task.estimatedDurationHours,
      isSafetyCritical: task.isSafetyCritical,
      minPeopleRequired: task.minPeopleRequired,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    }));

    return apiSuccess({
      tasks: transformedTasks,
      total,
      limit,
      offset,
    });
  } catch (err) {
    logError(err, { action: "admin/tasks" });
    return apiError("Failed to fetch tasks", 500);
  }
}

/**
 * POST /api/admin/tasks
 * Update task status.
 * Body: { taskId: string, action: "update_status", status: string }
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const body = await request.json();
    const validated = taskActionSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { taskId, action, status } = validated.data;

    if (action === "update_status") {
      let context: Awaited<ReturnType<typeof loadTaskStatusGuardContext>>;
      try {
        context = await loadTaskStatusGuardContext(taskId);
      } catch (err) {
        if (err instanceof ContractError && err.message.includes("Task not found")) {
          return apiError("Task not found", 404);
        }
        throw err;
      }

      if (context.task.assignee_id !== user.id && user.role !== "super_admin") {
        return apiError("You can only update tasks assigned to you", 403);
      }

      try {
        assertTaskStatusTransitionContract(context, status);
      } catch (err) {
        if (err instanceof ContractError) {
          const message = err.message.replace(/^Contract violation \([^)]*\): /, "");
          return apiError(message, 400);
        }
        throw err;
      }

      await db.update(tasks).set({ status, updatedAt: new Date().toISOString() }).where(eq(tasks.id, taskId));

      return apiSuccess({ success: true, action: "update_status" });
    }

    return apiError(`Unknown action: ${action}`, 400);
  } catch (err) {
    logError(err, { action: "admin/tasks" });
    return apiError("Failed to update task", 500);
  }
}
