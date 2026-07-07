import { dbAdmin } from "@playa-os/db/client";
import { tasks } from "@playa-os/db/schema";
import { and, eq, inArray } from "drizzle-orm";

import { ContractError } from "../contracts";
import {
  assertCanComplete,
  assertDependenciesMet,
  assertSafetyCriticalPreconditions,
  assertValidTaskStatus,
  assertValidTaskStatusTransition,
  type TaskDependency,
  type TaskStatus,
} from "../contracts/tasks";

interface TaskForStatusGuard {
  id: string;
  title: string;
  status: TaskStatus;
  is_safety_critical: boolean | null;
  assignee_id: string | null;
  dependencies: string[] | null;
}

export interface TaskStatusGuardContext {
  task: TaskForStatusGuard;
  dependencies: TaskDependency[];
}

export async function loadTaskStatusGuardContext(taskId: string, orgId?: string): Promise<TaskStatusGuardContext> {
  const task = await dbAdmin.query.tasks.findFirst({
    columns: {
      id: true,
      title: true,
      status: true,
      isSafetyCritical: true,
      assigneeId: true,
      dependencies: true,
    },
    where: orgId ? and(eq(tasks.id, taskId), eq(tasks.orgId, orgId)) : eq(tasks.id, taskId),
  });

  if (!task) {
    throw new ContractError("Task not found", "precondition");
  }

  const typedTask: TaskForStatusGuard = {
    id: task.id,
    title: task.title,
    status: task.status as TaskStatus,
    is_safety_critical: task.isSafetyCritical ?? null,
    assignee_id: task.assigneeId ?? null,
    dependencies: (task.dependencies as string[] | null) ?? null,
  };

  const dependencyIds = typedTask.dependencies ?? [];

  if (dependencyIds.length === 0) {
    return { task: typedTask, dependencies: [] };
  }

  // Fetch dependency tasks directly via Drizzle instead of the Supabase RPC
  const depRows = await dbAdmin.query.tasks.findMany({
    columns: { id: true, status: true, title: true },
    where: orgId ? and(inArray(tasks.id, dependencyIds), eq(tasks.orgId, orgId)) : inArray(tasks.id, dependencyIds),
  });

  const returnedIds = new Set(depRows.map((d) => d.id));
  const dependencies: TaskDependency[] = depRows.map((row) => ({
    id: row.id,
    status: row.status as TaskStatus | null,
    title: row.title,
  }));

  // Add placeholder entries for any dependency IDs that were not found
  const missing = dependencyIds.filter((id) => !returnedIds.has(id));
  for (const id of missing) {
    dependencies.push({
      id,
      status: null,
      title: `Missing dependency (${id})`,
    });
  }

  return { task: typedTask, dependencies };
}

export interface TaskStatusContractOptions {
  /** Allowed status slugs (from task_statuses). When provided, used by assertValidTaskStatus. */
  allowedStatusSlugs?: readonly string[];
  /** Slug that means "completed" (task_statuses.is_completed). Used for dependency and completion checks. */
  completedSlug?: string;
  /** Slug that means "cancelled" (terminal). Used by assertCanComplete. */
  cancelledSlug?: string;
}

/**
 * Enforce the runtime contract for a single task status transition.
 * Pass options when using configurable task statuses (task_statuses table).
 */
export function assertTaskStatusTransitionContract(
  context: TaskStatusGuardContext,
  nextStatus: string,
  options?: TaskStatusContractOptions,
): asserts nextStatus is TaskStatus {
  const completedSlug = options?.completedSlug ?? "completed";
  const cancelledSlug = options?.cancelledSlug ?? "cancelled";

  assertValidTaskStatus(nextStatus, options?.allowedStatusSlugs);

  const from = context.task.status;
  const to = nextStatus;

  assertValidTaskStatusTransition(from, to);

  if (from === to) return;

  const isSafetyCritical = context.task.is_safety_critical ?? false;

  if (from === "not_started" && to === "in_progress") {
    if (isSafetyCritical) {
      assertSafetyCriticalPreconditions(
        { is_safety_critical: true, status: from },
        context.dependencies,
        completedSlug,
      );
    } else {
      assertDependenciesMet(context.dependencies, completedSlug);
    }
  }

  if (to === completedSlug) {
    assertCanComplete(
      {
        status: from,
        is_safety_critical: isSafetyCritical,
        dependencies: context.dependencies,
      },
      completedSlug,
      cancelledSlug,
    );
  }
}
