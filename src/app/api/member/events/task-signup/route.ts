import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";

const taskSignupSchema = z.object({
  taskId: z.string().uuid("Invalid task ID"),
});

/**
 * POST /api/member/events/task-signup
 * Signs up the authenticated user for a summer camp task.
 * Returns 409 if the task is full.
 */
export async function POST(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = taskSignupSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const { taskId } = validated.data;

    // Check if task is full
    const { data: task } = await supabase
      .from("summer_camp_tasks")
      .select("max_signups, signups:summer_camp_task_signups(count)")
      .eq("id", taskId)
      .single();

    if (task?.max_signups) {
      const signupCount = (task.signups as unknown as { count: number }[])?.[0]?.count ?? 0;
      if (signupCount >= task.max_signups) {
        return apiError("This task is full", 409);
      }
    }

    const { data, error: insertError } = await supabase
      .from("summer_camp_task_signups")
      .insert({
        task_id: taskId,
        user_id: user.id,
      })
      .select("id")
      .single();

    if (insertError) {
      if (insertError.code === "23505") {
        return apiError("You are already signed up for this task", 409);
      }
      return apiError("Failed to sign up for task", 500);
    }

    return apiSuccess({ id: data.id }, 201);
  } catch (error) {
    logError(error, { action: "member/events/task-signup" });
    return apiError("Failed to sign up for task", 500);
  }
}
