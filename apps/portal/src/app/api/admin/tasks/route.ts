import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { tasks } from "@playa-os/db/schema";
import { ContractError } from "@playa-os/portal-data/contracts";
import { isBuiltInTaskStatus, TASK_STATUSES } from "@playa-os/portal-data/contracts/tasks";
import { getTaskStatuses, statusContractOptions } from "@playa-os/portal-data/tasks/categories";
import {
  assertTaskStatusTransitionContract,
  loadTaskStatusGuardContext,
} from "@playa-os/portal-data/tasks/task-status-contract";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

const taskActionSchema = z.object({
  taskId: z.string().min(1, "taskId is required"),
  action: z.literal("update_status"),
  // A slug, not z.enum(TASK_STATUSES): configurable statuses are validated
  // against the loaded rows by assertTaskStatusTransitionContract below.
  status: z.string().min(1, "status is required"),
});

/**
 * GET /api/admin/tasks
 * Returns tasks assigned to the authenticated admin.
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
    const rawLimit = Number.parseInt(searchParams.get("limit") ?? "50", 10);
    const rawOffset = Number.parseInt(searchParams.get("offset") ?? "0", 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 50;
    const offset = Number.isFinite(rawOffset) ? Math.max(rawOffset, 0) : 0;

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
      const validTeams = tasks.team.enumValues as readonly string[];
      if (!validTeams.includes(category)) {
        return apiError(`Invalid category. Must be one of: ${validTeams.join(", ")}`, 400);
      }
      conditions.push(eq(tasks.team, category as (typeof tasks.team.enumValues)[number]));
    }

    const whereClause = and(...conditions);

    const [taskResults, countResult] = await Promise.all([
      dbAdmin.query.tasks.findMany({
        where: whereClause,
        orderBy: [asc(tasks.dueDate)],
        limit,
        offset,
      }),
      dbAdmin.select({ count: sql<number>`count(*)` }).from(tasks).where(whereClause),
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
        context = await loadTaskStatusGuardContext(taskId, user.orgId);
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
        if (isBuiltInTaskStatus(context.task.status)) {
          // Built-in source: the static transition map is authoritative and the
          // common path needs no status-row read.
          assertTaskStatusTransitionContract(context, status);
        } else {
          // Custom source: load the configured rows so a custom terminal status
          // is not mistaken for a non-terminal one, and the destination is
          // validated against the configured slug list.
          const statusRows = await getTaskStatuses();
          assertTaskStatusTransitionContract(context, status, statusContractOptions(statusRows));
        }
      } catch (err) {
        if (err instanceof ContractError) {
          const message = err.message.replace(/^Contract violation \([^)]*\): /, "");
          return apiError(message, 400);
        }
        throw err;
      }

      await dbAdmin
        .update(tasks)
        .set({ status, updatedAt: new Date().toISOString() })
        .where(and(eq(tasks.id, taskId), eq(tasks.orgId, user.orgId)));

      return apiSuccess({ success: true, action: "update_status" });
    }

    return apiError(`Unknown action: ${action}`, 400);
  } catch (err) {
    logError(err, { action: "admin/tasks" });
    return apiError("Failed to update task", 500);
  }
}
