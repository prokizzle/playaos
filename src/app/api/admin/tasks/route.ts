import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { ContractError } from "@/lib/contracts";
import { TASK_STATUSES } from "@/lib/contracts/tasks";
import { logError } from "@/lib/errors/logger";
import { assertTaskStatusTransitionContract, loadTaskStatusGuardContext } from "@/lib/tasks/task-status-contract";
import type { Database } from "@/types/database";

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
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();

    if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
      return apiError("Admin access required", 403);
    }

    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get("status");
    const category = searchParams.get("category");
    const showAll = searchParams.get("all") === "true" && profile.role === "super_admin";
    const limit = Math.min(parseInt(searchParams.get("limit") || "50", 10), 100);
    const offset = parseInt(searchParams.get("offset") || "0", 10);

    let query = supabase
      .from("tasks")
      .select(
        `
        id,
        title,
        description,
        status,
        team,
        priority,
        phase,
        assignee_id,
        due_date,
        estimated_duration_hours,
        is_safety_critical,
        min_people_required,
        created_at,
        updated_at
      `,
        { count: "exact" },
      )
      .order("due_date", { ascending: true, nullsFirst: false });

    if (!showAll) {
      query = query.eq("assignee_id", user.id);
    }

    if (statusParam) {
      const statuses = statusParam
        .split(",")
        .filter((s) => TASK_STATUSES.includes(s as (typeof TASK_STATUSES)[number]));
      if (statuses.length > 0) {
        query = query.in("status", statuses as (typeof TASK_STATUSES)[number][]);
      }
    }

    if (category) {
      query = query.eq("team", category as Database["public"]["Enums"]["task_team"]);
    }

    query = query.range(offset, offset + limit - 1);

    const { data: tasks, error: queryError, count } = await query;

    if (queryError) {
      throw queryError;
    }

    const transformedTasks = (tasks || []).map((task) => ({
      id: task.id,
      title: task.title,
      description: task.description,
      status: task.status,
      team: task.team,
      priority: task.priority,
      phase: task.phase,
      assigneeId: task.assignee_id,
      dueDate: task.due_date,
      estimatedHours: task.estimated_duration_hours,
      isSafetyCritical: task.is_safety_critical,
      minPeopleRequired: task.min_people_required,
      createdAt: task.created_at,
      updatedAt: task.updated_at,
    }));

    return apiSuccess({
      tasks: transformedTasks,
      total: count || 0,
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
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();

    if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
      return apiError("Admin access required", 403);
    }

    const body = await request.json();
    const validated = taskActionSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const { taskId, action, status } = validated.data;

    if (action === "update_status") {
      let context: Awaited<ReturnType<typeof loadTaskStatusGuardContext>>;
      try {
        context = await loadTaskStatusGuardContext(supabase, taskId);
      } catch (err) {
        if (err instanceof ContractError && err.message.includes("Task not found")) {
          return apiError("Task not found", 404);
        }
        throw err;
      }

      if (context.task.assignee_id !== user.id && profile.role !== "super_admin") {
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

      const { error: updateError } = await supabase
        .from("tasks")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", taskId);

      if (updateError) {
        throw updateError;
      }

      return apiSuccess({ success: true, action: "update_status" });
    }

    return apiError(`Unknown action: ${action}`, 400);
  } catch (err) {
    logError(err, { action: "admin/tasks" });
    return apiError("Failed to update task", 500);
  }
}
