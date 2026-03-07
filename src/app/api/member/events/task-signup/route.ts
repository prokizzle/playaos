import type { NextRequest } from "next/server";

import { and, count, eq } from "drizzle-orm";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { summerCampTaskSignups, summerCampTasks } from "@/lib/drizzle/schema/schema";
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
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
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
    const task = await db.query.summerCampTasks.findFirst({
      columns: { maxSignups: true },
      where: eq(summerCampTasks.id, taskId),
    });

    if (task?.maxSignups) {
      const [signupCountRow] = await db
        .select({ count: count() })
        .from(summerCampTaskSignups)
        .where(eq(summerCampTaskSignups.taskId, taskId));
      const signupCount = Number(signupCountRow?.count ?? 0);
      if (signupCount >= task.maxSignups) {
        return apiError("This task is full", 409);
      }
    }

    // Insert signup - unique constraint on (task_id, user_id) handles duplicates
    const [signup] = await db
      .insert(summerCampTaskSignups)
      .values({
        taskId,
        userId: user.id,
        orgId: user.orgId,
      })
      .returning({ id: summerCampTaskSignups.id });

    return apiSuccess({ id: signup.id }, 201);
  } catch (err) {
    logError(err, { action: "member/events/task-signup" });
    // Check for unique constraint violation (already signed up)
    const message = err instanceof Error ? err.message : "";
    if (message.includes("23505") || message.includes("unique")) {
      return apiError("You are already signed up for this task", 409);
    }
    return apiError("Failed to sign up for task", 500);
  }
}
